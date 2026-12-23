// Play one locally hosted demo at once, with consent-aware anonymous marketing event.
const players=[...document.querySelectorAll('audio')];
const listened=new WeakSet();
players.forEach(player=>{
 player.addEventListener('play',()=>{
  players.forEach(other=>{if(other!==player&&!other.paused)other.pause();});
  if(!listened.has(player)){listened.add(player);window.I2MTracking?.trackListenSample?.();}
 });
 player.addEventListener('error',()=>{
  if(player.nextElementSibling?.classList.contains('audio-feedback'))return;
  const message=document.createElement('p');message.className='audio-feedback';message.setAttribute('role','status');
  message.textContent='Afspelen lukt niet. ';
  const link=document.createElement('a');link.href=player.querySelector('source')?.getAttribute('src')||'#';link.textContent='Open het fragment rechtstreeks';message.append(link);player.after(message);
 });
});
