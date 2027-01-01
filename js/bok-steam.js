// Draw only the rising steam and reflections. The porcelain and food stay still.
(() => {
  const art = document.querySelector('.art');
  const lid = document.getElementById('lid');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  art.append(canvas);
  // Keep the broth at the same coordinates while extending the plume to the viewport edge.
  let ceiling;
  function resize() {
    const box = art.getBoundingClientRect();
    if (!box.width) return;
    const unit = box.width / 480;
    const height = Math.max(260 * unit, box.top + box.height * .6 + 16);
    ceiling = 224 - height / unit;
    const scale = Math.min(2, unit * devicePixelRatio);
    canvas.style.height = height + 'px';
    canvas.width = Math.round(720 * scale);
    canvas.height = Math.round((224 - ceiling) * scale);
    ctx.setTransform(scale,0,0,scale,120*scale,-ceiling*scale);
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(document.body);
  observer.observe(art.parentElement);
  window.addEventListener('resize',resize);
  art.addEventListener('settled',resize);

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
    const travel = y - ceiling;
    for (let d = 0; d < travel; d += 2 + d*.014) {
      const h = d / travel;
      const wave = phase - 5*Math.log1p(d/75);
      const spread = Math.min(1, d/240);
      const drift = (x-240)*h + (5+32*spread)*Math.sin(wave) + 42*h*Math.sin(phase*.55-h*5);
      const radius = (12+27*spread+54*h) * (1+.22*Math.sin(wave*1.4));
      const density = Math.min(1,d/46) * Math.pow(1-h,1.55) * (.72+.28*Math.cos(wave));
      const center = x + drift;
      ctx.globalAlpha = .16 * density;
      ctx.drawImage(puff,center-radius,y-d-radius,radius*2,radius*2);
      ctx.globalAlpha = .52 * density;
      const core = radius * (.37+.1*h);
      ctx.drawImage(puff,center-core,y-d-core,core*2,core*2);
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
  let frame, last = -100, stoppedAt, pausedTime = 0;
  function paint(now) {
    frame = requestAnimationFrame(paint);
    if (now - last < 40) return;
    last = now;
    const t = (now - pausedTime) / 1000;
    ctx.clearRect(-120,ceiling,720,224-ceiling);
    shimmer(151,155,t*.53);
    shimmer(304,168,t*.62+.5);
    shimmer(342,123,t*.47+.3);
    for (const [x,y,speed] of sources) plume(x,y,speed,t);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (art.classList.contains('paused') || document.hidden) {
      stoppedAt ??= performance.now();
      return;
    }
    if (stoppedAt !== undefined) {
      pausedTime += performance.now() - stoppedAt;
      stoppedAt = undefined;
    }
    ctx.clearRect(-120,ceiling,720,224-ceiling);
    if (reduced.matches || (lid && !lid.classList.contains('open'))) return;
    frame = requestAnimationFrame(paint);
  }
  if (lid) new MutationObserver(sync).observe(lid,{attributes:true,attributeFilter:['class']});
  if (lid) new MutationObserver(sync).observe(art,{attributes:true,attributeFilter:['class']});
  reduced.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  sync();
})();
