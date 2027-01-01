(() => {
  const counter = document.querySelector('.bokTotal');
  if (!counter || location.origin !== 'https://pos.kr') return;
  const number = counter.querySelector('strong');
  // The campaign restarted at 777,777 when the stored event count was 14.
  const startingBowls = 777_777;
  const eventsAtRestart = 14;
  let latest = -1;

  async function update(increment) {
    try {
      const response = await fetch('https://pos-kr-bok-2027.choi31190.workers.dev/', {
        method: increment ? 'POST' : 'GET',
        credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: increment
      });
      if (!response.ok) return;
      const {total} = await response.json();
      if (!Number.isSafeInteger(total) || total <= latest) return;
      latest = total;
      const bowls = startingBowls + Math.max(0, total - eventsAtRestart);
      number.textContent = bowls.toLocaleString('ko-KR');
      counter.hidden = false;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      number.animate([{transform:'translateY(6px)', opacity:.2},{transform:'none', opacity:1}],{duration:450});
      if (increment) {
        const plus = document.createElement('span');
        plus.textContent = '+1';
        plus.setAttribute('aria-hidden','true');
        counter.append(plus);
        plus.animate([{opacity:1},{opacity:1,offset:.55},{opacity:0,transform:'translateY(-18px)'}],
          {duration:1600}).onfinish = () => plus.remove();
      }
    } catch {
      // A temporary outage must never interrupt the greeting or its playback.
    }
  }

  update(true);
  window.addEventListener('pageshow', e => { if (e.persisted) update(true); });
  // The maker hides the form only after successful validation.
  const maker = document.getElementById('maker');
  if (maker) maker.addEventListener('submit', () => { if (maker.hidden) update(true); });
  setInterval(() => { if (!document.hidden) update(false); }, 20000);
})();
