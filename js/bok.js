const $ = id => document.getElementById(id);
const toppings = [
  ['💰','지단','재물','통장에도 웃음에도\n여유가 넘치길'],
  ['🥩','소고기','건강','매일 잘 먹고\n늘 건강하시길'],
  ['🥟','만두','행복','작은 행복이\n하루하루 꽉 차길'],
  ['❤️','하트떡','사랑','사랑하는 이들과\n자주 마주 앉길'],
  ['⭐','별떡','성공','공들인 일이\n멋진 결실을 맺길']
];
const local = location.protocol === 'file:' || location.pathname.endsWith('.html');
const page = name => new URL(name + (local ? '.html' : ''), location.href);
// These three presets are part of the shared URL format. Keep existing entries stable.
function greetings(ids) {
  const wishes = ids.length ? ids.map(i => toppings[i][2]).join(', ') : '건강과 행복';
  return [
    wishes + ' 가득한 한 해 보내세요!',
    '따뜻한 떡국 한 그릇에 ' + wishes + ' 듬뿍 담아 보내요. 새해 복 많이 받으세요!',
    '새해에는 ' + wishes + ' 모두 곁에 머물길 바랍니다.'
  ];
}
function encodeText(text) {
  const bytes = new TextEncoder().encode(text);
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}
function link(name, data) {
  const preview = name === 'bok-gift' && !local;
  const url = page(preview ? 'bok-card' : name);
  if (preview) url.searchParams.set('to',encodeText(greeting(data[1])));
  const [from,to,ids,note] = data;
  const preset = preview ? greetings(ids).indexOf(note) : -1;
  url.hash = encodeText(JSON.stringify([from,to,ids,preset < 0 ? note : preset]));
  return url.href;
}
function readCard() {
  try {
    if (location.hash.length > 3000) return;
    const raw = atob(location.hash.replace(/^#(?:send=)?/,'').replaceAll('-','+').replaceAll('_','/'));
    const [from,to,ids,value] = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,c => c.charCodeAt(0))));
    if (!Array.isArray(ids) || ids.length!==3 || new Set(ids).size!==3 ||
        !ids.every(i => Number.isInteger(i) && toppings[i])) return;
    const note = Number.isInteger(value) ? greetings(ids)[value] : value;
    if (![from,to,note].every(s => typeof s === 'string' && s.trim()) ||
        Math.max(from.length,to.length)>16 || note.length>100) return;
    return {from,to,ids,note};
  } catch { return; }
}
window.addEventListener('hashchange', () => location.reload());
function addressee(name) {
  return name.replace(/(에게|께)$/, '').trim() || name;
}
function groupEnding(person) {
  if (/(여러분|분들|님들|임직원|일동)$/.test(person)) return '께';
  if (/(동창회|동문회|동호회|모임|팀|총무부|영업부)$/.test(person)) return ' 여러분께';
  if (/(가족|식구|모두|친구들|동료들|동창들|동문들|식구들|가족들|멤버들|팀원들)$/.test(person)) return '에게';
  return '';
}
function greeting(name) {
  if (/(에게|께)$/.test(name)) return name;
  return name + (groupEnding(name) || (name.endsWith('님') ? '께' : ' 님께'));
}
const card = readCard();
if ($('maker')) createCard();
else openCard();

function createCard() {
  const form = $('maker'), note = $('note');
  const {sender,recipient} = form.elements;
  const senderKey = 'bok.sender';
  try {
    const saved = localStorage.getItem(senderKey);
    if (saved && saved.length <= sender.maxLength) sender.value = saved;
  } catch { /* Storage may be disabled in an in-app browser. */ }
  // Only user edits persist. A name supplied by a card link must not change the default.
  sender.oninput = () => {
    try {
      const name = sender.value.trim();
      if (name) localStorage.setItem(senderKey,name);
      else localStorage.removeItem(senderKey);
    } catch { /* The current form still works without storage. */ }
  };
  let selected = [], automatic = true;
  let suggestion = null;
  function refresh() {
    [...$('choices').children].forEach((b,i) => {
      b.setAttribute('aria-pressed', selected.includes(i));
      b.disabled = selected.length === 3 && !selected.includes(i);
    });
    $('count').textContent = selected.length + ' / 3';
    $('error').textContent = '';
    if (automatic) note.value = selected.length === 3 || suggestion !== null ? greetings(selected)[suggestion ?? 0] : '';
  }
  toppings.forEach(([icon,name,meaning],i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span>' + icon + '</span>' + meaning + '<em>' + name + '</em>';
    b.onclick = () => {
      if (selected.includes(i)) selected = selected.filter(x => x !== i);
      else if (selected.length < 3) selected.push(i);
      refresh();
    };
    $('choices').append(b);
  });
  const transfer = card && location.hash.startsWith('#send=');
  if (card) {
    const addressed = addressee(card.to);
    sender.value = transfer ? card.from : (sender.value || (groupEnding(addressed) ? '' : addressed));
    recipient.value = transfer ? card.to : card.from;
    selected = card.ids;
    note.value = transfer ? card.note : '떡국 잘 먹었습니다. 보내주신 복에 제 마음까지 더해 돌려드려요!';
    automatic = false;
    if (!transfer) history.replaceState(null,'',location.pathname);
  }
  refresh();
  note.oninput = () => { automatic = !note.value.trim(); };
  $('preset').onclick = () => {
    suggestion = ((suggestion ?? 0) + 1) % 3;
    automatic = true;
    refresh();
  };
  let shareData, copyText;
  form.onsubmit = e => {
    e.preventDefault();
    const from = sender.value.trim(), to = recipient.value.trim();
    if (!from || !to) return $('error').textContent = '두 분의 이름을 입력해 주세요.';
    if (selected.length !== 3) return $('error').textContent = '고명 세 가지를 골라주세요.';
    refresh();
    const url = link('bok-gift',[from,to,selected,note.value.trim()]);
    const title = greeting(to) + ' 새해 떡국이 도착했어요';
    const message = title + '\n\n' + note.value.trim() + '\n\n' + from + ' 드림';
    shareData = {title, url};
    copyText = message + '\n\n' + url;
    $('preview').href = url;
    $('summary').textContent = message;
    form.hidden = true;
    $('ready').hidden = false;
    $('ready').querySelector('h2').focus();
    $('copyText').hidden = true;
    $('status').textContent = '복사하면 인사말 아래에 연하장 링크가 함께 들어가요.';
    if (location.protocol === 'file:') {
      $('copy').hidden = $('share').hidden = true;
      $('status').textContent = '로컬 미리보기입니다. 배포 후 링크를 공유할 수 있어요.';
    }
  };
  function showForm() {
    if (location.hash.startsWith('#send=')) history.replaceState(null,'',location.pathname);
    $('ready').hidden = true;
    form.hidden = false;
  }
  $('edit').onclick = () => {
    showForm();
    sender.focus();
  };
  $('another').onclick = () => {
    showForm();
    recipient.value = '';
    recipient.focus();
  };
  async function copyMessage() {
    $('copyText').hidden = true;
    try {
      await navigator.clipboard.writeText(copyText);
      $('status').textContent = '복사했어요. 문자나 카카오톡에 붙여넣으세요.';
    } catch {
      $('copyText').value = copyText;
      $('copyText').hidden = false;
      $('copyText').select();
      $('status').textContent = '선택된 내용을 복사해 보내세요.';
    }
  }
  $('copy').onclick = copyMessage;
  let sharing = false;
  function shareUnavailable() {
    const status = $('status');
    if (!/KAKAOTALK/i.test(navigator.userAgent)) {
      status.textContent = '이 브라우저에서는 공유창을 열 수 없어요. 복사하기를 이용해 주세요.';
      return;
    }
    // Keep the completed card in the fragment for both automatic and manual handoff.
    const resume = page('bok');
    resume.hash = 'send=' + new URL(shareData.url).hash.slice(1);
    history.replaceState(null,'',resume.href);
    status.textContent = '새 창이 안 열리면 카카오톡 메뉴에서 다른 브라우저로 열고 공유하기를 다시 눌러주세요.';
    location.assign('kakaotalk://web/openExternal?url=' + encodeURIComponent(resume.href));
  }
  $('share').onclick = async () => {
    if (sharing || $('share').hidden) return;
    if (typeof navigator.share !== 'function') return shareUnavailable();
    const status = $('status');
    sharing = true;
    status.textContent = '';
    try {
      await navigator.share(shareData);
    } catch (err) {
      if (err?.name !== 'AbortError') shareUnavailable();
    } finally {
      sharing = false;
    }
  };
  if (transfer) form.requestSubmit();
}

function scoop(index) {
  const spoon = $('spoon'), bite = $('bite'), ripple = $('ripple');
  const duration = 1950;
  const reach = [0, 6, -4][index];
  for (const el of [spoon, bite, ripple]) {
    el.getAnimations().forEach(animation => animation.cancel());
  }
  // Track the spoon bowl. Dip across the surface, level out and lift towards the viewer.
  const poses = [
    [0,   76,  31,  17, .89, 0],
    [.12, 50,  -6,   0, .95, 1],
    [.23, 25,  -2, -14, .98, 1],
    [.32, 12,  12, -24, .96, 1],
    [.40,  2,  15, -22, .95, 1],
    [.48, -5,  12, -17, .98, 1],
    [.58, -9,   0, -14, 1.02,1],
    [.70, -8, -22, -12, 1.08,1],
    [.81, -3, -45, -10, 1.14,1],
    [.91,  5, -62, -11, 1.18,.8],
    [1,   14, -75, -12, 1.2, 0]
  ];
  const timing = {duration,easing:'cubic-bezier(.35,0,.42,1)'};
  spoon.animate(poses.map(([offset,x,y,angle,size,opacity]) => ({
    offset, opacity,
    transform:'translate('+(x+reach)+'%,'+y+'%) rotate('+angle+'deg) scale('+size+')'
  })),timing);
  // Only the lower edge of the spoon passes under the broth.
  spoon.animate([.23,.38,.5].map(offset => ({
    offset,clipPath:offset === .38 ? 'polygon(0 28%,38% 54%,100% 100%,100% 0,0 0)' :
      'polygon(0 100%,38% 100%,100% 100%,100% 0,0 0)'
  })),timing);
  bite.animate([{opacity:0},{opacity:0,offset:.37},{opacity:1,offset:.47},{opacity:1}],
    timing);
  ripple.animate([{opacity:0,transform:'scale(.45)'},{opacity:.9,offset:.24},
    {opacity:0,transform:'scale(1.6)'}],{duration:760,delay:590,easing:'ease-out'});
}

function openCard() {
  $('again').href = page('bok');
  if (!card) {
    $('message').textContent = '연하장 링크가 잘렸거나 올바르지 않아요.';
    $('again').hidden = false;
    return;
  }
  const {from,to,ids,note} = card;
  $('title').textContent = greeting(to);
  document.title = greeting(to) + ' 새해 떡국이 도착했어요';
  $('message').textContent = from + (from.endsWith('님') ? '' : ' 님') + '이 떡국을 끓였어요.';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const art = document.querySelector('.art');
  const play = $('play'), captions = $('captions');
  captions.hidden = $('lid').hidden = false;
  const duration = 4700;
  let step = -1, paused = false, timer, deadline, remaining = 700;
  let frozen = [];

  function rise() {
    if (reduced.matches) return;
    captions.animate([
      {opacity:0, transform:'translateY(68px)', easing:'ease-out'},
      {opacity:1, transform:'translateY(36px)', offset:.16},
      {opacity:1, transform:'translateY(-36px)', offset:.84, easing:'ease-in'},
      {opacity:0, transform:'translateY(-68px)'}
    ], {duration});
  }

  function advance() {
    timer = undefined;
    if (step === -1) {
      $('lid').classList.add('open');
      remaining = 2100;
      if (!reduced.matches) captions.animate([
        {opacity:1,transform:'none'}, {opacity:0,transform:'translateY(-32px)'}
      ], {delay:1200,duration:900});
    } else if (step < ids.length) {
      captions.classList.add('serving');
      $('resting-spoon').hidden = true;
      const [icon,name,meaning,wish] = toppings[ids[step]];
      $('wish').textContent = icon + ' ' + name + ' 한 숟갈 · ' + meaning;
      $('letter').textContent = wish + '!';
      if (!reduced.matches) scoop(step);
      remaining = duration;
      rise();
    } else {
      const top = art.getBoundingClientRect().top;
      play.hidden = true;
      captions.classList.replace('serving','finished');
      document.removeEventListener('visibilitychange',sync);
      $('wish').textContent = '새해 복 많이 받으세요!';
      $('letter').textContent = note + '\n— ' + from + ' 드림';
      $('reply').href = link('bok',[from,to,ids,note]);
      $('again').hidden = $('reply').hidden = false;
      if (!reduced.matches) {
        const shift = top - art.getBoundingClientRect().top;
        art.parentElement.animate([{transform:'translateY(' + shift + 'px)'},{transform:'none'}],
          {duration:500,easing:'ease-out'}).onfinish = () => art.dispatchEvent(new Event('settled'));
        captions.animate([{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'}],
          {duration:700,easing:'ease-out'});
      }
      return;
    }
    step++;
    sync();
  }

  function sync() {
    if (paused || document.hidden) {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      remaining = Math.max(0,deadline-performance.now());
      art.classList.add('paused');
      frozen = art.parentElement.getAnimations({subtree:true}).filter(a => a.playState === 'running');
      frozen.forEach(a => a.pause());
    } else if (timer === undefined) {
      art.classList.remove('paused');
      frozen.forEach(a => a.play());
      frozen = [];
      deadline = performance.now() + remaining;
      timer = setTimeout(advance,remaining);
    }
  }
  play.onclick = () => {
    paused = !paused;
    play.textContent = paused ? '▶ 이어보기' : 'Ⅱ 일시정지';
    sync();
  };
  window.addEventListener('load', () => {
    play.hidden = false;
    document.addEventListener('visibilitychange',sync);
    sync();
  }, {once:true});
}
