const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../calc.js');

const people = (ids) => [...ids].map((id) => ({ id, name: id }));
const amounts = (shares) => Object.fromEntries(shares.map((s) => [s.id, s.amount]));
const nets = (rows) => Object.fromEntries(rows.map((r) => [r.id, r.net]));
const rowsOf = (obj) => Object.entries(obj).map(([id, net]) => ({ id, net }));
const expense = (amount, payerId, ids) => ({ amount, payerId, participantIds: [...ids] });

test('split: remainder goes to the first members', () => {
  assert.deepEqual(amounts(Calc.split(1000, ['A', 'B', 'C'], people('ABC'))), { A: 334, B: 333, C: 333 });
});

test('split: remainder follows member order, not selection order', () => {
  assert.deepEqual(amounts(Calc.split(101, ['C', 'B'], people('ABC'))), { B: 51, C: 50 });
});

test('split: amount smaller than the number of people', () => {
  assert.deepEqual(amounts(Calc.split(2, ['A', 'B', 'C'], people('ABC'))), { A: 1, B: 1, C: 0 });
});

test('balances: several expenses', () => {
  const expenses = [expense(900, 'A', 'ABC'), expense(300, 'B', 'ABC')];
  const rows = Calc.balances(people('ABC'), expenses);
  assert.deepEqual(rows.map((r) => r.owed), [400, 400, 400]);
  assert.deepEqual(nets(rows), { A: 500, B: -100, C: -400 });
  assert.equal(Calc.total(expenses), 1200);
});

test('balances: payer is not a participant', () => {
  const rows = Calc.balances(people('ABC'), [expense(100, 'A', 'BC')]);
  assert.deepEqual(nets(rows), { A: 100, B: -50, C: -50 });
});

test('entered amounts are used as they are, in member order', () => {
  const breakfast = { ...expense(1000, 'A', 'CBA'), shares: { C: 300, B: 300, A: 400 } };
  assert.deepEqual(Calc.sharesOf(breakfast, people('ABC')).map((s) => [s.id, s.amount]), [['A', 400], ['B', 300], ['C', 300]]);
  const rows = Calc.balances(people('ABC'), [breakfast]);
  assert.deepEqual(rows.map((r) => r.owed), [400, 300, 300]);
  assert.deepEqual(Calc.transfers(rows), [
    { from: 'B', to: 'A', amount: 300 },
    { from: 'C', to: 'A', amount: 300 },
  ]);
});

test('transfers: who pays whom', () => {
  assert.deepEqual(Calc.transfers(rowsOf({ A: 500, B: -100, C: -400 })), [
    { from: 'C', to: 'A', amount: 400 },
    { from: 'B', to: 'A', amount: 100 },
  ]);
});

test('transfers: nothing to do when even', () => {
  assert.deepEqual(Calc.transfers(rowsOf({ A: 0, B: 0 })), []);
});

test('transfers: several creditors', () => {
  const result = Calc.transfers(rowsOf({ A: 300, B: 200, C: -400, D: -100 }));
  assert.ok(result.length <= 3);
  assert.ok(result.every((t) => 'CD'.includes(t.from) && 'AB'.includes(t.to)));
});

test('random trips always settle to zero within N-1 transfers', () => {
  let seed = 42;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  for (let round = 0; round < 500; round++) {
    const members = people('ABCDEFGH'.slice(0, 1 + rand(8)));
    const expenses = Array.from({ length: 1 + rand(12) }, () => {
      const chosen = members.filter(() => rand(2)).map((m) => m.id);
      const ids = chosen.length ? chosen : [members[0].id];
      const payer = members[rand(members.length)].id;
      if (rand(2)) return expense(1 + rand(9999999), payer, ids);
      const shares = Object.fromEntries(ids.map((id) => [id, 1 + rand(1000000)]));
      return { ...expense(Object.values(shares).reduce((a, b) => a + b, 0), payer, ids), shares };
    });
    const rows = Calc.balances(members, expenses);
    assert.equal(rows.reduce((s, r) => s + r.net, 0), 0);

    const result = Calc.transfers(rows);
    const active = rows.filter((r) => r.net !== 0).length;
    assert.ok(result.length <= Math.max(0, active - 1));

    const after = nets(rows);
    for (const t of result) {
      assert.ok(Number.isInteger(t.amount) && t.amount > 0);
      after[t.from] += t.amount;
      after[t.to] -= t.amount;
    }
    assert.ok(Object.values(after).every((n) => n === 0));
    const payers = new Set(result.map((t) => t.from));
    assert.ok(result.every((t) => !payers.has(t.to)));
  }
});
