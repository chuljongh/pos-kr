const test = require('node:test');
const assert = require('node:assert/strict');
const preview = require('../api/bok-card.js');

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
  for (const label of ['하늘 님께','김 사장님께']) {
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
