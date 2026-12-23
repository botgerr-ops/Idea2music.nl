// The introductory promotion ended on 1 December 2026. SEO and visitors now get the same price from the static HTML.

const availability = document.querySelector('.availability');
fetch('/api/config', {cache:'no-store', signal:AbortSignal.timeout(8000)})
  .then(r => { if (!r.ok) throw new Error('config'); return r.json(); })
  .then(config => {
    if (config?.enabled) {
      document.querySelectorAll('[data-order-link]').forEach(link => { link.href = 'bestellen.html'; });
      availability.textContent = config.test ? 'Bestellen is beschikbaar in de testomgeving.' : 'Vul de vragenlijst in en reken veilig af via Mollie.';
    } else {
      availability.textContent = 'Online bestellen is nog niet geopend. Bekijk gerust de vragenlijst, of mail naar info@idea2music.nl.';
    }
  })
  .catch(() => { availability.textContent = 'De bestelstatus is nu niet bereikbaar. Bekijk de vragenlijst of mail naar info@idea2music.nl.'; });

const audio = document.querySelector('audio');
audio.addEventListener('error', () => { document.querySelector('.audio-feedback').hidden = false; });
audio.querySelector('source').addEventListener('error', () => { document.querySelector('.audio-feedback').hidden = false; });

// A new sample should stop the previous one, especially on mobile.
const players = [...document.querySelectorAll('audio')];
players.forEach(player => player.addEventListener('play', () => {
  players.forEach(other => { if (other !== player && !other.paused) other.pause(); });
}));
