const test = require('node:test');
const assert = require('node:assert/strict');
const preview = require('../api/bok-card.js');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

test('remember only the sender across visits and reuse the current card for another recipient', () => {
  const source = readFileSync(require.resolve('../js/bok.js'), 'utf8');
  const values = new Map();
  const localStorage = {
    getItem:key=>values.get(key), setItem:(key,value)=>values.set(key,value),
    removeItem:key=>values.delete(key)
  };
  function visit(hash = '') {
    const sender = {value:'',maxLength:16}, recipient = {value:'',focus() {}};
    const elements = {maker:{elements:{sender,recipient}},choices:{append(){},children:[]}};
    vm.runInNewContext(source, {
      URL, TextEncoder, TextDecoder, btoa, atob, localStorage,
      location:new URL('https://pos.kr/bok' + hash), history:{replaceState() {}},
      window:{addEventListener() {}},
      document:{createElement:()=>({}),getElementById:id=>elements[id] ??= {}}
    });
    return {sender,recipient,elements};
  }
  const first = visit();
  first.sender.value = '하늘';
  first.sender.oninput();
  first.recipient.value = '별님';
  first.elements.another.onclick();
  assert.equal(first.recipient.value,'');
  assert.equal(first.sender.value,'하늘');
  assert.deepEqual([...values.values()],['하늘']);
  const next = visit();
  assert.equal(next.sender.value,'하늘');
  assert.equal(next.recipient.value,'');
  const reply = visit('#' + token(JSON.stringify(['봄','친구',[0,1,2],'복 많이 받으세요'])));
  assert.equal(reply.sender.value,'하늘');
  assert.equal(reply.recipient.value,'봄');
  next.sender.value = '';
  next.sender.oninput();
  assert.equal(visit().sender.value,'');
  const groupReply = visit('#' + token(JSON.stringify(['봄','우리 가족',[0,1,2],'새해 복 많이 받으세요'])));
  assert.equal(groupReply.sender.value,'');
  assert.equal(groupReply.recipient.value,'봄');
});

function render(to) {
  let html;
  const headers = {};
  preview({query: {to}}, {
    setHeader(key,value) { headers[key] = value; },
    end(body) { html = body; }
  });
  assert.match(headers['Cache-Control'], /no-store/);
  assert.match(headers['X-Robots-Tag'], /noindex/);
  return html;
}

const token = label => Buffer.from(label).toString('base64url');

test('each recipient gets the same personalized HTML and social titles', () => {
  for (const label of ['하늘 님께','김 사장님께','우리 가족에게','동창 여러분께']) {
    const html = render(token(label));
    const title = label + ' 새해 떡국이 도착했어요';
    assert.ok(html.includes('<title>' + title + '</title>'));
    assert.ok(html.includes('property="og:title" content="' + title + '"'));
    assert.ok(html.includes('name="twitter:title" content="' + title + '"'));
    assert.ok(html.includes('property="og:image"'));
  }
});

test('invalid or missing recipient falls back to the original title', () => {
  for (const to of [undefined, ['two','values'], '!', token('가'.repeat(20)+'님께')]) {
    assert.ok(render(to).includes('<title>새해 떡국이 도착했어요</title>'));
  }
});

test('names cannot change the HTML structure', () => {
  const html = render(token('"><b>& 님께'));
  assert.ok(html.includes('&quot;&gt;&lt;b&gt;&amp; 님께'));
  assert.ok(!html.includes('<b>'));
});

test('native sharing uses title and URL, copy keeps the entire message and link', async () => {
  const source = readFileSync(require.resolve('../js/bok.js'), 'utf8');
  const elements = {};
  function element() {
    return { hidden: false, children: [], append(b) { this.children.push(b); }, setAttribute() {},
      querySelector() { return {focus() {}}; } };
  }
  let copied, shared;
  const sandbox = {
    URL, TextEncoder, TextDecoder, btoa, atob, location: new URL('https://pos.kr/bok'),
    window: {addEventListener() {}},
    navigator: {clipboard: {writeText(text) { copied = text; }}, share(data) { shared = data; }},
    document: {createElement: element, getElementById(id) { return elements[id] ??= element(); }}
  };
  elements.maker = {elements: {sender: {value:'하늘'},recipient: {value:'별님'}}};
  vm.runInNewContext(source,sandbox);
  for (const [input,expected] of [
    ['이태아','이태아 님께'],['김 사장님','김 사장님께'],['우리 가족','우리 가족에게'],
    ['우리 가족에게','우리 가족에게'],['동창 여러분','동창 여러분께'],
    ['친구들','친구들에게'],['사장님들','사장님들께'],['새봄 동창회','새봄 동창회 여러분께']
  ]) {
    assert.equal(sandbox.greeting(input),expected);
  }
  for (const b of elements.choices.children.slice(0,3)) b.onclick();
  for (let i = 0; i < 4; i++) {
    if (i === 3) {
      elements.note.value = '직접 쓴 덕담입니다.\n새해 복 많이 받으세요!';
      elements.note.oninput();
    }
    elements.maker.onsubmit({preventDefault() {}});
    const text = '별님께 새해 떡국이 도착했어요\n\n' + elements.note.value + '\n\n하늘 드림';
    await elements.copy.onclick();
    assert.equal(elements.summary.textContent, text);
    const url = elements.preview.href;
    assert.equal(copied, text + '\n\n' + url);
    await elements.share.onclick();
    assert.equal(elements.share.hidden, false);
    assert.deepEqual({...shared}, {title: '별님께 새해 떡국이 도착했어요', url});
    sandbox.location = new URL(url);
    assert.equal(vm.runInNewContext('readCard().note',sandbox), elements.note.value);
    assert.ok(render(sandbox.location.searchParams.get('to')).includes('<title>별님께 새해 떡국이 도착했어요</title>'));
    if (i < 3) elements.preset.onclick();
  }
  copied = null;
  sandbox.navigator.share = undefined;
  elements.maker.onsubmit({preventDefault() {}});
  assert.equal(elements.share.hidden, false);
  await elements.share.onclick();
  assert.equal(copied, null);
  assert.match(elements.status.textContent, /공유창/);
  sandbox.navigator.userAgent = 'Android KAKAOTALK';
  let handoff, address;
  sandbox.location = new URL('https://pos.kr/bok');
  sandbox.location.assign = value => { handoff = new URL(value); };
  sandbox.history = {replaceState: (_,__,url) => { address = url; }};
  await elements.share.onclick();
  assert.equal(handoff.protocol, 'kakaotalk:');
  assert.equal(handoff.searchParams.get('url'), address);
  assert.equal(address, 'https://pos.kr/bok#send=' + new URL(shared.url).hash.slice(1));
  assert.equal(copied, null);
  sandbox.navigator.userAgent = 'browser';
  sandbox.navigator.share = async () => { throw new Error('unavailable'); };
  elements.maker.onsubmit({preventDefault() {}});
  await elements.share.onclick();
  assert.match(elements.status.textContent, /공유창/);
  sandbox.navigator.share = async () => { throw {name:'AbortError'}; };
  await elements.share.onclick();
  assert.equal(elements.status.textContent, '');
  assert.equal(copied, null);
  let finish, calls = 0;
  sandbox.navigator.share = () => new Promise(resolve => { calls++; finish = resolve; });
  const pending = elements.share.onclick();
  await elements.share.onclick();
  assert.equal(calls, 1);
  finish();
  await pending;
  assert.equal(elements.status.textContent, '');
  sandbox.location = new URL(address);
  elements.maker.requestSubmit = () => elements.maker.onsubmit({preventDefault() {}});
  vm.runInNewContext(source,{...sandbox});
  assert.equal(elements.preview.href,shared.url);
});
