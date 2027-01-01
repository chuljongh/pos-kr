// Draw only the rising steam and reflections. The porcelain and food stay still.
(() => {
  const art = document.querySelector('.art');
  const lid = document.getElementById('lid');
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 448;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  art.append(canvas);
  ctx.scale(2, 2);

  // Reuse a soft puff for the widening, translucent edges of each plume.
  const puff = document.createElement('canvas');
  puff.width = puff.height = 96;
  const brush = puff.getContext('2d');
  const mist = brush.createRadialGradient(48,48,0,48,48,48);
  mist.addColorStop(0, '#fffef4');
  mist.addColorStop(.45, '#fffdf595');
  mist.addColorStop(1, '#fff9ef00');
  brush.fillStyle = mist;
  brush.fillRect(0,0,96,96);

  const sources = [[146,139,2.6],[195,128,3.2],[241,150,2.9],[287,118,2.4],[334,145,3.1]];
  function plume(x, y, speed, t) {
    const phase = t * speed + x;
    for (let i = 0; i < 72; i++) {
      const h = i / 72;
      const wave = phase - h * 8;
      const drift = (5 + 14*h) * Math.sin(wave) + 13*h * Math.sin(phase*.54 - h*5);
      const radius = (12 + 30*h) * (1 + .2*Math.sin(wave*1.4));
      const fade = Math.min(1, (1-h)*4);
      const density = Math.sin(Math.PI*h) * (.72 + .28*Math.cos(wave)) * fade;
      ctx.globalAlpha = .18 * density * (1 - .45*h);
      ctx.drawImage(puff, x+drift-radius, y*(1-h)-radius, radius*2, radius*2);
      ctx.globalAlpha = .48 * density;
      ctx.drawImage(puff, x+drift-radius*.42, y*(1-h)-8, radius*.84, 16);
    }
  }
  function shimmer(x, y, phase) {
    const age = phase % 1;
    ctx.globalAlpha = .72 * Math.sin(Math.PI * age);
    ctx.strokeStyle = '#fff9da';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x,y,5+age*22,2+age*7,0,.2,2.65);
    ctx.stroke();
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame, last = -100;
  function paint(now) {
    frame = requestAnimationFrame(paint);
    if (now - last < 40) return;
    last = now;
    const t = now / 1000;
    ctx.clearRect(0,0,480,224);
    shimmer(151,155,t*.53);
    shimmer(304,168,t*.62+.5);
    shimmer(342,123,t*.47+.3);
    for (const [x,y,speed] of sources) plume(x,y,speed,t);
  }
  function sync() {
    cancelAnimationFrame(frame);
    ctx.clearRect(0,0,480,224);
    if (document.hidden || reduced.matches || (lid && !lid.classList.contains('open'))) return;
    frame = requestAnimationFrame(paint);
  }
  if (lid) new MutationObserver(sync).observe(lid,{attributes:true,attributeFilter:['class']});
  reduced.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  sync();
})();
