const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const page = readFileSync(join(process.cwd(), 'bok-gift.html'), 'utf8');
const title = '새해 떡국이 도착했어요';
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Message preview crawlers see the addressee only. Card contents stay in the fragment.
module.exports = function preview(req, res) {
  const token = req.query.to;
  const label = typeof token === 'string' && /^[\w-]{1,100}$/.test(token)
    ? Buffer.from(token, 'base64url').toString('utf8').trim() : '';
  const valid = label.length <= 21 && /.+(께|에게)$/.test(label) && !/[\u0000-\u001f\ufffd]/.test(label);
  const escaped = label.replace(/[&<>"']/g, c => entities[c]);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(valid ? page.replaceAll(title, () => escaped + ' ' + title) : page);
};
