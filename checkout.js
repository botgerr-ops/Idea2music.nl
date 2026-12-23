import {fields,validateOrder,euro,priceAt,PROMO_END} from './lib/order-rules.js';
const form=document.getElementById('order-form');
const pay=document.getElementById('pay-button');
const feedback=document.getElementById('form-feedback');
for(const id of ['review-button','edit-button','new-attempt']) document.getElementById(id).disabled=false;
let config={enabled:false,amountCents:priceAt()}, busy=false, identity=null, submittedPayload=null, dirty=false, navigating=false;
const freshIdentity=()=>({orderId:crypto.randomUUID(),token:Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,'0')).join('')});
const answers=()=>{
 const data={...Object.fromEntries(new FormData(form)),terms:form.elements.terms.checked,digitalConsent:form.elements.digitalConsent.checked};
 const lyrics=document.getElementById('own-lyrics')?.value.trim();
 const voice=document.getElementById('voice')?.value;
 if(document.getElementById('invoice-type')?.value==='private'){data.company='';data.vatNumber='';}
 if(lyrics) data.story=[data.story.trim(), 'Eigen songtekst (aangeleverd):\n'+lyrics].filter(Boolean).join('\n\n');
 if(voice && data.style.trim()) data.style=data.style.trim()+' | Stem: '+voice;
 return data;
};

// Keep the original invoice and payment fields unchanged. Only their presentation
// is reorganised: a personal story, the musical choices, then customer details.
const questions=document.getElementById('questions');
const originalGroups=[...questions.querySelectorAll(':scope > fieldset')];
if(originalGroups.length!==4)throw Error('Onverwachte opbouw van het bestelformulier.');
const stepDefinitions=[
 {title:'Uw verhaal',hint:'Voor wie is het lied en welke herinneringen maken het bijzonder?',groups:[originalGroups[2]],keys:['recipient','occasion','story']},
 {title:'De muziek',hint:'Kies de stijl, sfeer en taal. Een lastige naam? Schrijf de uitspraak erbij.',groups:[originalGroups[3]],keys:['style','mood','language','pronunciation']},
 {title:'Uw gegevens',hint:'Nog even de contact- en factuurgegevens, daarna kunt u alles controleren.',groups:[originalGroups[0],originalGroups[1]],keys:['name','email','phone','billingStreet','billingNumber','billingPostalCode','billingCity','billingCountry','company','vatNumber']}
];
const heading=document.getElementById('form-title');
const context=document.getElementById('step-context');
const progress=[...document.querySelectorAll('[data-progress-step]')];
const reviewButton=document.getElementById('review-button');
const panels=stepDefinitions.map((step,index)=>{
 const panel=document.createElement('section');
 panel.className='order-step';panel.dataset.step=String(index);
 step.groups.forEach(group=>panel.append(group));
 const actions=document.createElement('div');actions.className='step-actions';
 if(index>0){
  const back=document.createElement('button');back.type='button';back.className='text-button step-back';
  back.textContent='← Vorige stap';back.addEventListener('click',()=>showStep(index-1));actions.append(back);
 }
 if(index<stepDefinitions.length-1){
  const next=document.createElement('button');next.type='button';next.className='button step-next';
  next.textContent=index===0?'Verder naar de muziek →':'Verder naar uw gegevens →';
  next.addEventListener('click',()=>{
   const {errors}=validateOrder(answers());
   if(showErrors(errors,step.keys)){window.I2MTracking?.trackOrderStep?.(index+1);showStep(index+1);}
  });
  actions.append(next);
 }else actions.append(reviewButton);
 panel.append(actions);questions.append(panel);
 return panel;
});
heading.tabIndex=-1;
function showStep(index,focus=true){
 panels.forEach((panel,i)=>{panel.hidden=i!==index;});
 progress.forEach((item,i)=>{
  if(i===index)item.setAttribute('aria-current','step');
  else item.removeAttribute('aria-current');
  item.classList.toggle('is-complete',i<index);
 });
 heading.textContent=stepDefinitions[index].title;context.textContent=stepDefinitions[index].hint;
 if(focus){heading.focus({preventScroll:true});heading.scrollIntoView({behavior:'auto',block:'start'});}
}
showStep(0,false);
const momentMap={persoonlijk:'',verjaardag:'Verjaardag',liefde:'Liefde',bruiloft:'Bruiloft',jubileum:'Jubileum',afscheid:'Afscheid / pensioen'};
const requestedMoment=new URLSearchParams(location.search).get('moment');
if(Object.hasOwn(momentMap,requestedMoment) && momentMap[requestedMoment]) form.elements.occasion.value=momentMap[requestedMoment];
function syncChips(field){
 for(const button of document.querySelectorAll('[data-fill]')){
  if(!field||button.dataset.fill===field) button.setAttribute('aria-pressed',String(form.elements[button.dataset.fill].value===button.dataset.value));
 }
}
for(const button of document.querySelectorAll('[data-fill]')) button.addEventListener('click',()=>{
 const input=form.elements[button.dataset.fill];
 input.value=button.dataset.value;input.dispatchEvent(new Event('input',{bubbles:true}));syncChips(button.dataset.fill);
});
syncChips();
const invoiceType=document.getElementById('invoice-type');
function syncInvoiceType(){
 const business=invoiceType.value==='business';
 for(const key of ['company','vatNumber']){
  const input=form.elements[key], field=input.closest('.field');
  field.hidden=!business;
  // Do not disable or remove existing fields; legacy payload and validation stay the same.
 }
}
if(invoiceType){invoiceType.addEventListener('change',()=>syncInvoiceType());syncInvoiceType();}
document.querySelectorAll('a[href^="#"]').forEach(link=>link.addEventListener('click',()=>{
 const target=document.getElementById(link.getAttribute('href').slice(1));if(target?.tagName==='DETAILS')target.open=true;
}));
function openPolicy(){const target=document.getElementById(location.hash.slice(1));if(target?.tagName==='DETAILS')target.open=true;}
window.addEventListener('hashchange',openPolicy);openPolicy();
function showErrors(errors,keys=[...Object.keys(fields),'terms','digitalConsent']) {
 for(const key of keys){const el=form.elements[key];el.setAttribute('aria-invalid',String(!!errors[key]));document.getElementById(`${key}-error`).textContent=errors[key]||'';}
 const first=keys.find(key=>errors[key]);if(first)form.elements[first].focus();return !first;
}
function displayPrice(){document.querySelectorAll('[data-price]').forEach(el=>el.textContent=euro(config.amountCents));if(Date.now()>=PROMO_END)document.querySelector('[data-offer]').textContent='Eén persoonlijk samengesteld en gecontroleerd lied met songtekst.';pay.textContent=`Bestellen en betalen — ${euro(config.amountCents)}`;}
async function loadConfig(){try{const r=await fetch('/api/config',{signal:AbortSignal.timeout(10000),cache:'no-store'});if(!r.ok)throw Error();config=await r.json();displayPrice();document.getElementById('availability').textContent=config.enabled?(config.test?'Testomgeving: er worden geen echte betalingen gedaan.':'Uw aanvraag wordt pas definitief nadat Mollie uw betaling bevestigt.'):'Online bestellen is nog niet geopend. U kunt het formulier bekijken; betalen is nog niet mogelijk. Vragen? Mail info@idea2music.nl.';}catch{document.getElementById('availability').textContent='De bestelstatus is niet bereikbaar. Probeer later opnieuw of mail info@idea2music.nl.';}pay.disabled=!config.enabled;}
document.getElementById('review-button').addEventListener('click',()=>{
 const {values,errors}=validateOrder(answers());delete errors.terms;delete errors.digitalConsent;
 const firstInvalid=Object.keys(fields).find(key=>errors[key]);
 if(firstInvalid){
  const index=stepDefinitions.findIndex(step=>step.keys.includes(firstInvalid));
  showStep(index);
  showErrors(errors,stepDefinitions[index].keys);
  return;
 }
 const dl=document.getElementById('order-summary');dl.replaceChildren();
 const groups=[['Uw verhaal',stepDefinitions[0].keys,0],['De muziek',stepDefinitions[1].keys,1],['Contact en factuur',stepDefinitions[2].keys,2]];
 for(const [label,keys,index]of groups){
  const block=document.createElement('div');block.className='order-summary-group';
  const heading=document.createElement('dt');heading.textContent=label;
  const edit=document.createElement('button');edit.type='button';edit.className='review-edit';edit.textContent='Wijzigen';edit.setAttribute('aria-label',label+' wijzigen');
  edit.addEventListener('click',()=>{questions.hidden=false;document.getElementById('review').hidden=true;showStep(index);});
  const editContainer=document.createElement('dd');editContainer.append(edit);
  const list=document.createElement('dl');list.className='order-summary-details';
  for(const key of keys){if(!values[key])continue;const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=fields[key].label;dd.textContent=values[key];list.append(dt,dd);}
  const detail=document.createElement('dd');detail.className='order-summary-content';detail.append(list);
  block.append(heading,editContainer,detail);dl.append(block);
 }
 window.I2MTracking?.trackOrderStep?.(3);
 progress.forEach((item,i)=>{if(i===3)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');item.classList.toggle('is-complete',i<3);});
 questions.hidden=true;document.getElementById('review').hidden=false;
 heading.textContent='Controleer uw aanvraag';context.textContent='Klopt alles? Daarna gaat u veilig betalen via Mollie.';
 document.getElementById('review-title').focus();feedback.textContent='';
});
document.getElementById('edit-button').addEventListener('click',()=>{if(busy)return;questions.hidden=false;document.getElementById('review').hidden=true;showStep(0);});
document.getElementById('new-attempt').addEventListener('click',()=>{if(busy)return;identity=null;submittedPayload=null;feedback.textContent='U kunt opnieuw afrekenen. Een eerdere geslaagde betaling kunt u terugvinden via de link van Mollie.';document.getElementById('new-attempt').hidden=true;});
let started=false;
form.addEventListener('input',event=>{dirty=true;if(!started){started=true;window.I2MTracking?.trackOrderStart?.();}if(event.target.name)syncChips(event.target.name);if(event.target.name){event.target.setAttribute('aria-invalid','false');const error=document.getElementById(`${event.target.name}-error`);if(error)error.textContent='';}if(event.target.tagName==='TEXTAREA'){event.target.style.height='auto';event.target.style.height=`${event.target.scrollHeight}px`;}});
window.addEventListener('beforeunload',event=>{if(dirty&&!navigating){event.preventDefault();event.returnValue='';}});
form.addEventListener('submit',async event=>{
 event.preventDefault();if(busy||!config.enabled)return;
 const {values,errors}=validateOrder(answers());if(!showErrors(errors))return;
 const payload=JSON.stringify(values);
 if(submittedPayload&&submittedPayload!==payload){feedback.textContent='Er is al een betaalpoging gestart met andere gegevens. Rond die af of controleer eerst de betaalstatus. Start daarna zo nodig een nieuwe aanvraag.';return;}
 identity ||= freshIdentity();submittedPayload=payload;busy=true;pay.disabled=true;pay.setAttribute('aria-busy','true');pay.textContent='Betaalpagina openen…';feedback.textContent='';
 try{
  const response=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...identity,answers:values,amountCents:config.amountCents}),signal:AbortSignal.timeout(25000)});
  const data=await response.json();
  if(!response.ok){
   if(data.errors){
    const firstField=Object.keys(fields).find(key=>data.errors[key]);
    if(firstField){
     questions.hidden=false;document.getElementById('review').hidden=true;
     const index=stepDefinitions.findIndex(step=>step.keys.includes(firstField));
     showStep(index);showErrors(data.errors,stepDefinitions[index].keys);
    }else showErrors(data.errors,['terms','digitalConsent']);
   }
   if(response.status===409)document.getElementById('new-attempt').hidden=false;
   throw Error(data.message||'Betalen is nu niet mogelijk. Probeer opnieuw.');
  }
  const statusUrl=`/bestelling.html#${identity.orderId}:${identity.token}`;
  try{sessionStorage.setItem('idea2music-order',JSON.stringify(identity));}catch{/* The fragment in the Mollie return URL also carries access. */}
  if(!data.paid&&data.checkoutUrl)window.I2MTracking?.trackInitiateCheckout(config.amountCents);
  navigating=true;window.location.assign(data.paid?statusUrl:data.checkoutUrl);
 }catch(error){feedback.textContent=error.name==='TimeoutError'?'De reactie duurt te lang. Probeer opnieuw: dezelfde betaalpoging wordt hervat.':error.message;busy=false;pay.disabled=!config.enabled;pay.removeAttribute('aria-busy');displayPrice();}
});
window.addEventListener('pageshow',()=>{navigating=false;busy=false;pay.removeAttribute('aria-busy');loadConfig();});
