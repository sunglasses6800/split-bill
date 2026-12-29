// Validation and persistence. Every change re-reads storage first, so two open
// tabs do not overwrite each other. Results are { ok: true, data, id? } or
// { ok: false, code, message, errors? } where errors maps a field to its message.
const Store = (() => {
  const KEY = 'split-bill';
  const MAX_AMOUNT = 9999999;

  const MESSAGES = {
    corrupt: '無法讀取已保存的資料，可能已損毀或來自不同版本。',
    unavailable: '瀏覽器不允許讀取儲存空間，資料無法載入。',
    save: '保存失敗，這次變更沒有存下來。請確認瀏覽器的儲存空間後再試一次。',
    missing: '這筆資料已經不存在，可能在另一個分頁被刪除了。',
    invalid: '請修正標示的欄位。',
  };

  const fail = (code, extra) => ({ ok: false, code, message: MESSAGES[code], ...extra });
  const invalid = (errors) => fail('invalid', { errors });

  let counter = 0;
  const newId = () =>
    Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 10);

  const isText = (v) => typeof v === 'string' && v.trim() !== '';
  const isAmount = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_AMOUNT;
  const unique = (list) => new Set(list).size === list.length;

  // Typed text to a whole amount: blank is 0, anything unusable is NaN.
  function parseAmount(text) {
    const trimmed = text.trim();
    if (!/^[0-9]*$/.test(trimmed)) return NaN;
    return Number(trimmed) <= MAX_AMOUNT ? Number(trimmed) : NaN;
  }

  const sum = (list) => list.reduce((a, b) => a + b, 0);

  // shares is optional; expenses without it are split evenly.
  function hasValidShares(e) {
    if (e.shares === undefined) return true;
    if (!e.shares || typeof e.shares !== 'object') return false;
    const ids = Object.keys(e.shares);
    const amounts = Object.values(e.shares);
    return ids.length === e.participantIds.length && ids.every((id) => e.participantIds.includes(id)) &&
      amounts.every(isAmount) && sum(amounts) === e.amount;
  }

  function isValidTrip(trip) {
    if (!trip || !isText(trip.id) || !isText(trip.name)) return false;
    if (!Array.isArray(trip.members) || !Array.isArray(trip.expenses)) return false;
    if (!trip.members.every((m) => m && isText(m.id) && isText(m.name))) return false;
    const ids = trip.members.map((m) => m.id);
    return unique(ids) && trip.expenses.every((e) =>
      e && isText(e.id) && isText(e.title) && isAmount(e.amount) && ids.includes(e.payerId) &&
      Array.isArray(e.participantIds) && e.participantIds.length > 0 &&
      unique(e.participantIds) && e.participantIds.every((id) => ids.includes(id)) &&
      hasValidShares(e));
  }

  const isValidData = (data) =>
    Boolean(data) && data.version === 1 && Array.isArray(data.trips) && data.trips.every(isValidTrip);

  // getStorage is a function because merely touching localStorage can throw.
  function create(getStorage) {
    function load() {
      let raw;
      try {
        raw = getStorage().getItem(KEY);
      } catch {
        return fail('unavailable');
      }
      if (raw === null) return { ok: true, data: { version: 1, trips: [] } };
      try {
        const data = JSON.parse(raw);
        return isValidData(data) ? { ok: true, data } : fail('corrupt');
      } catch {
        return fail('corrupt');
      }
    }

    // change(data) edits the fresh copy and returns a failure, or undefined / { id }.
    function mutate(change) {
      const loaded = load();
      if (!loaded.ok) return loaded.code === 'unavailable' ? fail('save') : loaded;
      const outcome = change(loaded.data);
      if (outcome && outcome.ok === false) return outcome;
      try {
        getStorage().setItem(KEY, JSON.stringify(loaded.data));
      } catch {
        return fail('save');
      }
      return { ok: true, data: loaded.data, ...outcome };
    }

    function mutateTrip(tripId, change) {
      return mutate((data) => {
        const trip = data.trips.find((t) => t.id === tripId);
        return trip ? change(trip) : fail('missing');
      });
    }

    function reset() {
      try {
        getStorage().removeItem(KEY);
      } catch {
        return fail('save');
      }
      return load();
    }

    function addTrip(rawName) {
      const name = rawName.trim();
      if (!name) return invalid({ name: '請輸入旅行名稱。' });
      return mutate((data) => {
        const id = newId();
        data.trips.push({ id, name, members: [], expenses: [] });
        return { id };
      });
    }

    function deleteTrip(tripId) {
      return mutate((data) => {
        const index = data.trips.findIndex((t) => t.id === tripId);
        if (index < 0) return fail('missing');
        data.trips.splice(index, 1);
      });
    }

    function checkMemberName(trip, name, ownId) {
      if (!name) return invalid({ name: '請輸入成員名稱。' });
      if (trip.members.some((m) => m.id !== ownId && m.name === name)) {
        return invalid({ name: `已經有「${name}」了，請換一個名稱。` });
      }
    }

    function addMember(tripId, rawName) {
      const name = rawName.trim();
      return mutateTrip(tripId, (trip) => {
        const problem = checkMemberName(trip, name);
        if (problem) return problem;
        const id = newId();
        trip.members.push({ id, name });
        return { id };
      });
    }

    function renameMember(tripId, memberId, rawName) {
      const name = rawName.trim();
      return mutateTrip(tripId, (trip) => {
        const member = trip.members.find((m) => m.id === memberId);
        if (!member) return fail('missing');
        const problem = checkMemberName(trip, name, memberId);
        if (problem) return problem;
        member.name = name;
      });
    }

    function deleteMember(tripId, memberId) {
      return mutateTrip(tripId, (trip) => {
        const index = trip.members.findIndex((m) => m.id === memberId);
        if (index < 0) return fail('missing');
        if (trip.expenses.some((e) => e.payerId === memberId || e.participantIds.includes(memberId))) {
          return invalid({ name: `「${trip.members[index].name}」已經有支出，不能刪除。` });
        }
        trip.members.splice(index, 1);
      });
    }

    function checkShares(trip, entered, amount) {
      if (!entered.every(([id]) => trip.members.some((m) => m.id === id))) return '有成員已被刪除，請重新填寫。';
      const bad = trip.members.filter((m) => entered.some(([id, n]) => id === m.id && Number.isNaN(n)));
      if (bad.length) {
        return `${bad.map((m) => `「${m.name}」`).join('、')}的金額請填 0 到 9,999,999 的整數，不含逗號或小數。`;
      }
      const difference = amount - sum(entered.map(([, n]) => n));
      if (isAmount(amount) && difference !== 0) {
        const gap = Math.abs(difference).toLocaleString('en-US');
        return `每人金額的合計要等於總金額，目前${difference > 0 ? '還差' : '超過'} ${gap} 元。`;
      }
    }

    // Omit expenseId to add. Amounts are the raw text the user typed. With input.shareTexts
    // ({ memberId: text }) each member owes what was entered; otherwise participantIds split evenly.
    function saveExpense(tripId, input, expenseId) {
      return mutateTrip(tripId, (trip) => {
        const existing = trip.expenses.find((e) => e.id === expenseId);
        if (expenseId && !existing) return fail('missing');

        const isMember = (id) => trip.members.some((m) => m.id === id);
        const title = input.title.trim();
        const amount = parseAmount(input.amount);
        const entered = input.shareTexts &&
          Object.entries(input.shareTexts).map(([id, text]) => [id, parseAmount(text)]).filter(([, n]) => n !== 0);
        const participantIds = entered ? entered.map(([id]) => id) : [...new Set(input.participantIds)];

        const errors = {};
        if (!title) errors.title = '請輸入品項。';
        if (!isAmount(amount)) errors.amount = '請輸入 1 到 9,999,999 的整數，不含逗號或小數。';
        if (!isMember(input.payerId)) errors.payer = '請選擇付款人。';
        if (entered) {
          const message = checkShares(trip, entered, amount);
          if (message) errors.shares = message;
        } else if (!participantIds.length) errors.participants = '請至少選擇一位分攤成員。';
        else if (!participantIds.every(isMember)) errors.participants = '有成員已被刪除，請重新選擇。';
        if (Object.keys(errors).length) return invalid(errors);

        const fields = { title, amount, payerId: input.payerId, participantIds };
        if (entered) fields.shares = Object.fromEntries(entered);
        if (existing) {
          delete existing.shares;
          Object.assign(existing, fields);
          return { id: existing.id };
        }
        const id = newId();
        trip.expenses.push({ id, ...fields });
        return { id };
      });
    }

    function deleteExpense(tripId, expenseId) {
      return mutateTrip(tripId, (trip) => {
        const index = trip.expenses.findIndex((e) => e.id === expenseId);
        if (index < 0) return fail('missing');
        trip.expenses.splice(index, 1);
      });
    }

    return {
      load, reset, addTrip, deleteTrip, addMember, renameMember, deleteMember, saveExpense, deleteExpense,
    };
  }

  return { KEY, parseAmount, create };
})();

if (typeof module !== 'undefined') module.exports = Store;
