const countryCodes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
const normalize = value => String(value ?? '').trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const byName = new Map(countryCodes.map(code=>[normalize(code),code]));
for(const lang of ['nl','en','de','fr']){
 const display = new Intl.DisplayNames(lang,{type:'region',fallback:'none'});
 for(const code of countryCodes){
  const name=display.of(code);
  if(name && !byName.has(normalize(name))) byName.set(normalize(name),code);
 }
}
for(const [name,code] of [['holland','NL'],['united kingdom','GB'],['uk','GB'],['usa','US']]) byName.set(name,code);
export const reviewCountry = country => byName.get(normalize(country));

const amsterdamDay = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
const isoDay = day => day.toISOString().slice(0,10);

// The shop aims for the next working day. Use Amsterdam calendar dates (not UTC payment dates).
export function estimatedDelivery(paidAt) {
 if(!paidAt || !Number.isFinite(Date.parse(paidAt))) return undefined;
 const day = new Date(amsterdamDay.format(new Date(paidAt))+'T12:00:00Z');
 const fixedClosures = new Set(['01-01','04-27','12-25','12-26']);
 // Easter holidays: Gregorian computus.
 const springClosures = year => {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
  const h=(19*a+b-d-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30;
  const l=(32+2*e+2*Math.floor(c/4)-h-c%4)%7;
  const m=Math.floor((a+11*h+22*l)/451), n=h+l-7*m+114;
  const easter=Date.UTC(year,Math.floor(n/31)-1,n%31+1,12);
  return [-2,1,39,50].map(offset=>isoDay(new Date(easter+offset*86400000)));
 };
 do { day.setUTCDate(day.getUTCDate()+1); }
 while([0,6].includes(day.getUTCDay()) || fixedClosures.has(isoDay(day).slice(5)) ||
  springClosures(day.getUTCFullYear()).includes(isoDay(day)));
 return isoDay(day);
}

export function googleReviewDetails(row,env,origin) {
 if(env.GOOGLE_CUSTOMER_REVIEWS_ENABLED === 'false' || origin!=='https://www.idea2music.nl' ||
    new URL(env.PUBLIC_SITE_URL).origin!==origin || !env.MOLLIE_API_KEY.startsWith('live_') ||
    row.payment_status!=='paid' || !row.payment_id || row.cancellation_requested_at) return null;
 const data=JSON.parse(row.payload_json);
 const delivery_country=reviewCountry(data.billingCountry), estimated_delivery_date=estimatedDelivery(row.paid_at);
 if(!delivery_country || !estimated_delivery_date || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email??'')) return null;
 return {merchant_id:5937761304,order_id:row.id,email:data.email,delivery_country,estimated_delivery_date};
}
