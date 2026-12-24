let bound=false;
export function offerGoogleReview(available,identity){
 const section=document.getElementById('google-review');
 if(!section)return;
 section.hidden=!available;
 if(!available||bound)return;
 bound=true;
 const button=document.getElementById('google-review-button');
 const status=document.getElementById('google-review-status');
 button.addEventListener('click',async()=>{
  if(button.disabled || section.hidden)return;
  button.disabled=true;
  status.textContent='Google Klantenreviews openen…';
  let script;
  try {
   const response=await fetch('/api/google-review?id='+encodeURIComponent(identity.orderId),{
    method:'POST',headers:{Authorization:'Bearer '+identity.token},cache:'no-store',signal:AbortSignal.timeout(10000)
   });
   if(!response.ok)throw Error('review unavailable');
   const details=await response.json();
   if(details.merchant_id!==5937761304||details.order_id!==identity.orderId)throw Error('invalid review response');
   await new Promise((resolve,reject)=>{
    const callback='idea2musicRenderGoogleReview';
    const timer=setTimeout(()=>reject(Error('google reviews timeout')),12000);
    window[callback]=()=>{
     if(!window.gapi?.load){clearTimeout(timer);reject(Error('google reviews unavailable'));return;}
     window.gapi.load('surveyoptin',()=>{
      clearTimeout(timer);
      try { window.gapi.surveyoptin.render(details); resolve(); } catch(error) { reject(error); }
     });
    };
    script=document.createElement('script');
    script.src='https://apis.google.com/js/platform.js?onload='+callback;
    script.async=true;
    script.referrerPolicy='no-referrer';
    script.onerror=()=>{clearTimeout(timer);reject(Error('google reviews failed'));};
    document.head.appendChild(script);
   });
   status.textContent='Kies in het venster van Google of u een uitnodiging wilt ontvangen.';
  } catch {
   script?.remove();
   status.textContent='Google Klantenreviews is nu niet beschikbaar. Je bestelling is ongewijzigd.';
   button.disabled=false;
  } finally {delete window.idea2musicRenderGoogleReview;}
 });
}
