// Pure settlement maths. All amounts are whole TWD.
const Calc = (() => {
  // Split evenly; the first members (in member-list order) absorb the remainder.
  function split(amount, participantIds, members) {
    const ordered = members.filter((m) => participantIds.includes(m.id));
    const base = Math.floor(amount / ordered.length);
    const remainder = amount % ordered.length;
    return ordered.map((m, i) => ({ id: m.id, amount: base + (i < remainder ? 1 : 0) }));
  }

  // What each participant owes: the entered amounts if there are any, otherwise an even split.
  function sharesOf(expense, members) {
    if (!expense.shares) return split(expense.amount, expense.participantIds, members);
    return members
      .filter((m) => expense.participantIds.includes(m.id))
      .map((m) => ({ id: m.id, amount: expense.shares[m.id] }));
  }

  function total(expenses) {
    return expenses.reduce((sum, e) => sum + e.amount, 0);
  }

  function balances(members, expenses) {
    const rows = members.map((m) => ({ id: m.id, paid: 0, owed: 0, net: 0 }));
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const e of expenses) {
      byId.get(e.payerId).paid += e.amount;
      for (const share of sharesOf(e, members)) {
        byId.get(share.id).owed += share.amount;
      }
    }
    for (const r of rows) r.net = r.paid - r.owed;
    return rows;
  }

  // Largest debtor pays largest creditor until everyone is even (at most N-1 transfers).
  function transfers(rows) {
    const left = rows.map((r) => ({ id: r.id, net: r.net }));
    const result = [];
    for (;;) {
      let from = null;
      let to = null;
      for (const r of left) {
        if (r.net < 0 && (!from || r.net < from.net)) from = r;
        if (r.net > 0 && (!to || r.net > to.net)) to = r;
      }
      if (!from || !to) return result;
      const amount = Math.min(-from.net, to.net);
      from.net += amount;
      to.net -= amount;
      result.push({ from: from.id, to: to.id, amount });
    }
  }

  return { split, sharesOf, total, balances, transfers };
})();

if (typeof module !== 'undefined') module.exports = Calc;
