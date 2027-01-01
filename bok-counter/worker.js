// One shared tally for the greeting campaign, separate from restaurant records.
export class BokTotal {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS tally (id INTEGER PRIMARY KEY, total INTEGER NOT NULL)');
    this.sql.exec('INSERT OR IGNORE INTO tally VALUES (1,0)');
  }

  async fetch(request) {
    const query = request.method === 'POST'
      ? 'UPDATE tally SET total = total + 1 WHERE id = 1 RETURNING total'
      : 'SELECT total FROM tally WHERE id = 1';
    return Response.json(this.sql.exec(query).one(), {headers: {
      'Access-Control-Allow-Origin': 'https://pos.kr',
      'Cache-Control': 'no-store'
    }});
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/') return new Response(null,{status:404});
    if (request.method === 'POST') {
      if (request.headers.get('Origin') !== 'https://pos.kr') return new Response(null,{status:403});
    } else if (request.method !== 'GET') return new Response(null,{status:405});
    return env.TOTAL.get(env.TOTAL.idFromName('2027')).fetch(request);
  }
};
