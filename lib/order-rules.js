export const CONSENT_VERSION = '2026-11-14-v1';
export const NEW_CONSENT_VERSION = '2026-12-24-v2';
export const REVISION = 'Eén gratis aanpassingsronde is inbegrepen: mail ons binnen 7 dagen na levering wat je wilt verbeteren binnen je oorspronkelijke verhaal en muziekkeuze. Een nieuw verhaal of een compleet andere stijl is een nieuwe opdracht. Je wettelijke rechten bij een gebrekkig product blijven ongewijzigd.';
export const HOLIDAY = 'Feestdagen en weekends tellen niet mee als werkdagen. Ook rond kerst en oud en nieuw kun je bestellen; eerder leveren kan als het lukt. Heb je je lied op een specifieke datum nodig? Mail ons vooraf op info@idea2music.nl.';
export const PROMO_END = Date.parse('2026-12-01T00:00:00+01:00');
export const DELIVERY = 'We streven naar levering binnen 1 werkdag na betaling en een complete vragenlijst. Weekenden en feestdagen tellen niet mee. Bij drukte informeren we je tijdig als het langer duurt.';
export const CONSENT = 'Ik geef toestemming om mijn persoonlijke lied binnen de bedenktijd te leveren. Ik begrijp dat mijn wettelijke bedenktijd vervalt zodra ik met het downloaden of afspelen begin, nadat ik hiervan een bevestiging heb ontvangen.';
export function priceAt(now = Date.now()) { return now < PROMO_END ? 750 : 1500; }
export function euro(cents) { return new Intl.NumberFormat('nl-NL', {style:'currency', currency:'EUR'}).format(cents / 100); }
export const fields = {
 name: {label:'Je naam', min:2, max:100},
 email: {label:'Je e-mailadres', min:5, max:254},
 phone: {label:'Telefoonnummer', min:0, max:30},
 billingStreet: {label:'Straat (factuuradres)', min:2, max:120},
 billingNumber: {label:'Huisnummer en toevoeging', min:1, max:20},
 billingPostalCode: {label:'Postcode', min:3, max:20},
 billingCity: {label:'Woonplaats', min:2, max:100},
 billingCountry: {label:'Land', min:2, max:80},
 company: {label:'Bedrijfsnaam', min:0, max:120},
 vatNumber: {label:'Btw-nummer', min:0, max:32},
 recipient: {label:'Voor wie is het lied?', min:1, max:100},
 occasion: {label:'Gelegenheid', min:1, max:150},
 story: {label:'Je verhaal', min:20, max:4000},
 style: {label:'Muziekstijl', min:1, max:150},
 mood: {label:'Sfeer', min:1, max:150},
 language: {label:'Taal', min:1, max:100},
 pronunciation: {label:'Uitspraak van namen', min:0, max:500}
};
export const addressKeys = ['billingStreet','billingNumber','billingPostalCode','billingCity'];
export function isDomesticPrivateInvoice(data) {
 return data?.invoiceType==='private' && /^(nl|nederland|netherlands)$/i.test(String(data?.billingCountry||'').trim()) && !data.company && !data.vatNumber;
}
export function validateOrder(input) {
 const values = {}, errors = {};
 const modern=Object.hasOwn(input||{},'invoiceType');
 const optionalAddress=isDomesticPrivateInvoice(input) && !addressKeys.some(key=>String(input[key]||'').trim());
 for (const [key, spec] of Object.entries(fields)) {
  const value = typeof input?.[key] === 'string' ? input[key].trim() : '';
  values[key] = value;
  if(value.length < spec.min && !(optionalAddress && addressKeys.includes(key))) errors[key] = key === 'story' ? 'Vertel iets meer: gebruik minimaal 20 tekens.' : 'Vul dit veld in.';
  if(value.length > spec.max) errors[key] = `Gebruik maximaal ${spec.max} tekens.`;
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) errors[key]='Verwijder de ongeldige tekens.';
 }
 if(modern) {
  values.invoiceType=['private','private_full','business'].includes(input.invoiceType)?input.invoiceType:'';
  if(!values.invoiceType) errors.invoiceType='Kies particulier of zakelijk.';
  if(values.invoiceType==='business' && !values.company) errors.company='Vul je bedrijfsnaam in.';
  if(values.invoiceType!=='business' && (values.company || values.vatNumber)) errors.invoiceType='Kies zakelijk voor bedrijfsgegevens.';
 }
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email='Vul een geldig e-mailadres in.';
 for(const name of ['terms','digitalConsent']) { values[name] = input?.[name] === true; if(!values[name]) errors[name]='Vink dit aan om door te gaan.'; }
 return {values,errors};
}
