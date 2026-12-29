const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../store.js');
const Calc = require('../calc.js');

function fakeStorage() {
  const map = new Map();
  return {
    failWrites: false,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      if (this.failWrites) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
  };
}

function setup(names = ['A', 'B', 'C']) {
  const storage = fakeStorage();
  const store = Store.create(() => storage);
  const tripId = store.addTrip('花蓮三日').id;
  const ids = names.map((n) => store.addMember(tripId, n).id);
  const trip = () => store.load().data.trips.find((t) => t.id === tripId);
  const raw = () => storage.getItem(Store.KEY);
  return { storage, store, tripId, ids, trip, raw };
}

const input = (ids, extra) => ({ title: '晚餐', amount: '900', payerId: ids[0], participantIds: ids, ...extra });

test('data survives a reload', () => {
  const { storage, store, tripId, ids } = setup();
  store.saveExpense(tripId, input(ids));
  store.saveExpense(tripId, input(ids, { title: '飲料', amount: '300', payerId: ids[1] }));
  const trip = Store.create(() => storage).load().data.trips[0];
  assert.equal(trip.name, '花蓮三日');
  assert.deepEqual(trip.members.map((m) => m.name), ['A', 'B', 'C']);
  assert.deepEqual(trip.expenses.map((e) => e.amount), [900, 300]);
});

test('failed write is reported and changes nothing', () => {
  const { storage, store, tripId, ids, raw } = setup();
  const before = raw();
  storage.failWrites = true;
  const result = store.saveExpense(tripId, input(ids));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'save');
  assert.equal(raw(), before);
});

test('blocked storage is reported instead of throwing', () => {
  const store = Store.create(() => { throw new Error('SecurityError'); });
  assert.equal(store.load().code, 'unavailable');
  assert.equal(store.addTrip('x').code, 'save');
  assert.equal(store.reset().ok, false);
});

test('unreadable data is never overwritten until reset', () => {
  const badExpense = { id: 'e', title: 't', amount: 5, payerId: 'gone', participantIds: ['m'] };
  const badTrip = { id: 't', name: 'n', members: [{ id: 'm', name: 'A' }], expenses: [badExpense] };
  const cases = [
    '{broken', 'null', '[]',
    JSON.stringify({ version: 2, trips: [] }),
    JSON.stringify({ version: 1, trips: [null] }),
    JSON.stringify({ version: 1, trips: [badTrip] }),
  ];
  for (const bad of cases) {
    const storage = fakeStorage();
    storage.setItem(Store.KEY, bad);
    const store = Store.create(() => storage);
    assert.equal(store.load().code, 'corrupt', bad);
    assert.equal(store.addTrip('x').code, 'corrupt', bad);
    assert.equal(storage.getItem(Store.KEY), bad);
    assert.deepEqual(store.reset().data.trips, []);
    assert.equal(store.addTrip('x').ok, true);
  }
});

test('trips: blank name rejected, delete leaves other trips alone', () => {
  const { store, tripId } = setup();
  assert.ok(store.addTrip('   ').errors.name);
  const other = store.addTrip(' 露營 ').id;
  assert.equal(store.deleteTrip(tripId).ok, true);
  const { trips } = store.load().data;
  assert.deepEqual(trips.map((t) => [t.id, t.name]), [[other, '露營']]);
  assert.equal(store.deleteTrip(tripId).code, 'missing');
});

test('members: added last, blank and duplicate names rejected', () => {
  const { store, tripId, trip, raw } = setup();
  store.addMember(tripId, ' 小明 ');
  assert.deepEqual(trip().members.map((m) => m.name), ['A', 'B', 'C', '小明']);
  const before = raw();
  assert.ok(store.addMember(tripId, '小明').errors.name);
  assert.ok(store.addMember(tripId, '  ').errors.name);
  assert.equal(raw(), before);
});

test('members: joining later does not change existing expenses', () => {
  const { store, tripId, ids, trip } = setup();
  store.saveExpense(tripId, input(ids));
  store.addMember(tripId, 'D');
  assert.deepEqual(trip().expenses[0].participantIds, ids);
});

test('members: rename keeps the link to expenses and rejects duplicates', () => {
  const { store, tripId, ids, trip } = setup();
  store.saveExpense(tripId, input(ids));
  assert.equal(store.renameMember(tripId, ids[0], '阿明').ok, true);
  assert.equal(trip().members[0].name, '阿明');
  assert.equal(trip().expenses[0].payerId, ids[0]);
  assert.ok(store.renameMember(tripId, ids[0], 'B').errors.name);
  assert.ok(store.renameMember(tripId, ids[0], ' ').errors.name);
  assert.equal(store.renameMember(tripId, ids[0], '阿明').ok, true);
  assert.equal(trip().members[0].name, '阿明');
});

test('members: only unused members can be deleted', () => {
  const { store, tripId, ids, trip } = setup();
  store.saveExpense(tripId, input(ids, { participantIds: [ids[1]] }));
  assert.ok(store.deleteMember(tripId, ids[0]).errors.name, 'payer');
  assert.ok(store.deleteMember(tripId, ids[1]).errors.name, 'participant');
  assert.equal(store.deleteMember(tripId, ids[2]).ok, true);
  assert.deepEqual(trip().members.map((m) => m.id), [ids[0], ids[1]]);
});

test('expenses: payer may be outside the participants', () => {
  const { store, tripId, ids, trip } = setup();
  assert.equal(store.saveExpense(tripId, input(ids, { participantIds: [ids[1], ids[2]] })).ok, true);
  assert.deepEqual(trip().expenses[0].participantIds, [ids[1], ids[2]]);
});

test('expenses: invalid input is rejected and nothing is saved', () => {
  const { store, tripId, ids, raw } = setup();
  const before = raw();
  for (const amount of ['0', '-5', '1.5', 'abc', '', '1e3', '1,000', '10000000']) {
    assert.ok(store.saveExpense(tripId, input(ids, { amount })).errors.amount, amount);
  }
  assert.ok(store.saveExpense(tripId, input(ids, { title: ' ' })).errors.title);
  assert.ok(store.saveExpense(tripId, input(ids, { payerId: '' })).errors.payer);
  assert.ok(store.saveExpense(tripId, input(ids, { participantIds: [] })).errors.participants);
  assert.equal(raw(), before);
  for (const amount of ['1', '9999999']) {
    assert.equal(store.saveExpense(tripId, input(ids, { amount })).ok, true);
  }
});

test('expenses: edit and delete', () => {
  const { store, tripId, ids, trip, raw } = setup();
  const id = store.saveExpense(tripId, input(ids)).id;
  store.saveExpense(tripId, input(ids, { amount: '1200' }), id);
  assert.deepEqual(trip().expenses.map((e) => [e.id, e.amount]), [[id, 1200]]);
  const before = raw();
  assert.ok(store.saveExpense(tripId, input(ids, { amount: '0' }), id).errors.amount);
  assert.equal(raw(), before);
  store.deleteExpense(tripId, id);
  assert.deepEqual(trip().expenses, []);
  assert.equal(store.saveExpense(tripId, input(ids), id).code, 'missing');
});

test('two stores on the same storage do not overwrite each other', () => {
  const { storage, store, tripId, ids, trip } = setup();
  const other = Store.create(() => storage);
  store.load();
  other.load();
  store.saveExpense(tripId, input(ids));
  other.saveExpense(tripId, input(ids, { title: '飲料' }));
  store.addMember(tripId, 'D');
  assert.deepEqual(trip().expenses.map((e) => e.title), ['晚餐', '飲料']);
  assert.equal(trip().members.length, 4);
});

const custom = (ids, texts, extra) =>
  input(ids, { amount: '1000', shareTexts: Object.fromEntries(ids.map((id, i) => [id, texts[i]])), ...extra });

test('entered amounts: saved per member, blank and 0 mean not sharing', () => {
  const { store, tripId, ids, trip } = setup(['A', 'B', 'C', 'D']);
  assert.equal(store.saveExpense(tripId, custom(ids, ['400', ' 600 ', '', '0'])).ok, true);
  const [saved] = trip().expenses;
  assert.deepEqual(saved.shares, { [ids[0]]: 400, [ids[1]]: 600 });
  assert.deepEqual(saved.participantIds, [ids[0], ids[1]]);
  assert.equal(store.deleteMember(tripId, ids[2]).ok, true);
  assert.equal(store.deleteMember(tripId, ids[3]).ok, true);
  assert.ok(store.deleteMember(tripId, ids[1]).errors.name);
});

test('entered amounts: must add up to the total', () => {
  const { store, tripId, ids, raw } = setup();
  const before = raw();
  assert.match(store.saveExpense(tripId, custom(ids, ['400', '300', ''])).errors.shares, /還差 300 元/);
  assert.match(store.saveExpense(tripId, custom(ids, ['400', '300', '400'])).errors.shares, /超過 100 元/);
  assert.match(store.saveExpense(tripId, custom(ids, ['', '', ''])).errors.shares, /還差 1,000 元/);
  assert.equal(raw(), before);
});

test('entered amounts: unusable values name the member', () => {
  const { store, tripId, ids, raw } = setup();
  const before = raw();
  for (const text of ['-1', '1.5', 'abc', '1,000', '10000000']) {
    const { errors } = store.saveExpense(tripId, custom(ids, ['400', text, '300']));
    assert.match(errors.shares, /「B」/, text);
    assert.doesNotMatch(errors.shares, /「A」/);
  }
  const { errors } = store.saveExpense(tripId, custom(ids, ['400', '300', '300'], { amount: 'x' }));
  assert.ok(errors.amount);
  assert.equal(errors.shares, undefined);
  assert.ok(store.saveExpense(tripId, custom([...ids, 'gone'], ['400', '300', '200', '100'])).errors.shares);
  assert.equal(raw(), before);
});

test('entered amounts: switch to an even split and back', () => {
  const { store, tripId, ids, trip } = setup();
  const id = store.saveExpense(tripId, custom(ids, ['400', '300', '300'])).id;
  assert.ok(store.saveExpense(tripId, custom(ids, ['400', '300', '300'], { amount: '1200' }), id).errors.shares);
  assert.equal(trip().expenses[0].amount, 1000);
  assert.equal(store.saveExpense(tripId, input(ids, { amount: '1000' }), id).ok, true);
  assert.equal('shares' in trip().expenses[0], false);
  assert.deepEqual(Calc.sharesOf(trip().expenses[0], trip().members).map((s) => s.amount), [334, 333, 333]);
  assert.equal(store.saveExpense(tripId, custom(ids, ['1000', '', '']), id).ok, true);
  assert.deepEqual(trip().expenses[0].participantIds, [ids[0]]);
});

test('data saved before entered amounts existed still loads; bad shares are not overwritten', () => {
  const members = ['a', 'b', 'c'].map((id) => ({ id, name: id }));
  const old = { id: 'e', title: '早餐', amount: 1000, payerId: 'a', participantIds: ['a', 'b', 'c'] };
  const open = (expense) => {
    const storage = fakeStorage();
    const text = JSON.stringify({ version: 1, trips: [{ id: 't', name: '台中3日', members, expenses: [expense] }] });
    storage.setItem(Store.KEY, text);
    return { store: Store.create(() => storage), unchanged: () => storage.getItem(Store.KEY) === text };
  };
  const [trip] = open(old).store.load().data.trips;
  assert.deepEqual(Calc.balances(trip.members, trip.expenses).map((r) => r.net), [666, -333, -333]);
  assert.equal(open({ ...old, shares: { a: 400, b: 300, c: 300 } }).store.load().ok, true);
  const badShares = [
    null, 'x', { a: 400, b: 300, c: 200 }, { a: 500, b: 500 }, { a: 400, b: 300, d: 300 },
    { a: 1000, b: 0, c: 0 }, { a: 1200, b: -100, c: -100 },
  ];
  for (const shares of badShares) {
    const { store, unchanged } = open({ ...old, shares });
    assert.equal(store.load().code, 'corrupt', JSON.stringify(shares));
    assert.equal(store.addTrip('x').code, 'corrupt');
    assert.ok(unchanged());
  }
});
