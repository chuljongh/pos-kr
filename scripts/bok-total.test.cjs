const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

test('one shared tally, reads never increment, outside posts rejected', async () => {
  const {DatabaseSync} = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const {default: worker, BokTotal} = await import('../bok-counter/worker.js');
  const object = new BokTotal({storage:{sql:{exec(query) {
    const stmt = db.prepare(query);
    if (stmt.columns().length) return {one:() => stmt.get()};
    stmt.run();
  }}}});
  const env = {TOTAL:{idFromName:name=>name,get:()=>object}};
  const call = (method,origin='https://pos.kr') =>
    worker.fetch(new Request('https://example.com/',{method,headers:{origin}}),env);
  assert.equal((await call('POST','https://example.org')).status,403);
  for (const [method,total] of [['GET',0],['POST',1],['POST',2],['GET',2]]) {
    assert.deepEqual(await (await call(method)).json(),{total});
  }
  db.close();
});

test('opening and completing each increment, polls only read and stale responses are ignored',async () => {
  const requests = [], number = {}, maker = {addEventListener(_,fn){this.submit = fn;}};
  const el = {hidden:true,querySelector:()=>number};
  const context = {
    location:{origin:'https://pos.kr'}, document:{querySelector:()=>el,getElementById:()=>maker},
    window:{addEventListener(){}}, setInterval(fn){context.poll = fn;},
    fetch:(_,options)=>new Promise(resolve=>requests.push({options,resolve})),
    matchMedia:()=>({matches:true})
  };
  vm.runInNewContext(readFileSync(require.resolve('../js/bok-total.js'),'utf8'),context);
  maker.submit();
  maker.hidden = true;
  maker.submit();
  context.poll();
  assert.deepEqual(requests.map(r=>r.options.method),['POST','POST','GET']);
  for (const i of [1,2,0]) {
    requests[i].resolve({ok:true,json:()=>({total:[1,2,3][i]})});
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(number.textContent,'3');
});
