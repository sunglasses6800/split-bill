// Rendering and events. User text only ever reaches the page through textContent or value.
(() => {
  const store = Store.create(() => window.localStorage);
  const $ = (id) => document.getElementById(id);
  const EXPENSE_FIELDS = ['title', 'amount', 'payer', 'participants', 'shares'];

  let data = { version: 1, trips: [] };
  let tripId = null;
  let renamingId = null;
  let editingId = null; // expense being edited; null while adding

  const trip = () => data.trips.find((t) => t.id === tripId);
  const number = (n) => n.toLocaleString('en-US');
  const money = (n) => `${number(n)} 元`;
  const signed = (n) => (n > 0 ? '+' : '') + number(n);

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }
  const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });

  function showBanner(message) {
    $('banner-text').textContent = message;
    $('banner').hidden = !message;
  }

  function show(view) {
    for (const id of ['view-trips', 'view-trip', 'view-corrupt']) $(id).hidden = id !== view;
  }

  // Applies a store result. Field errors go to onInvalid; the page keeps its state on failure.
  function apply(result, onInvalid) {
    if (result.ok) {
      data = result.data;
      showBanner('');
      $('member-error').textContent = '';
      return true;
    }
    if (result.code === 'invalid') onInvalid(result.errors);
    else if (result.code === 'corrupt') show('view-corrupt');
    else {
      showBanner(result.message);
      if (result.code === 'missing') refresh();
    }
    return false;
  }

  // Reload from storage after another tab removed something.
  function refresh() {
    const loaded = store.load();
    if (loaded.code === 'corrupt') return show('view-corrupt');
    if (loaded.ok) data = loaded.data;
    if (tripId && trip()) {
      renamingId = null;
      if (editingId && !trip().expenses.some((e) => e.id === editingId)) closeExpenseForm();
      renderTrip();
    } else {
      openTrips();
    }
  }

  // ---- Trip list ----

  function openTrips() {
    tripId = null;
    renderTrips();
    show('view-trips');
  }

  function renderTrips() {
    $('trips-empty').hidden = data.trips.length > 0;
    $('trip-list').replaceChildren(...data.trips.map((t) => {
      const open = button('', () => openTrip(t.id), 'open main');
      open.append(
        el('strong', { textContent: t.name }),
        el('span', { className: 'sub', textContent: `${t.members.length} 人・${money(Calc.total(t.expenses))}` }),
      );
      return el('li', {}, open, button('刪除', () => {
        if (!confirm(`確定刪除「${t.name}」？其中的成員和支出都會刪除，無法復原。`)) return;
        if (apply(store.deleteTrip(t.id))) renderTrips();
      }, 'danger'));
    }));
  }

  $('trip-form').onsubmit = (event) => {
    event.preventDefault();
    $('trip-name-error').textContent = '';
    const result = store.addTrip($('trip-name').value);
    if (!apply(result, (errors) => { $('trip-name-error').textContent = errors.name; })) return;
    $('trip-name').value = '';
    openTrip(result.id);
  };

  $('trip-name').oninput = () => { $('trip-name-error').textContent = ''; };

  // ---- Trip page ----

  function openTrip(id) {
    tripId = id;
    renamingId = null;
    $('member-name').value = '';
    $('member-error').textContent = '';
    $('trip-name-error').textContent = '';
    closeExpenseForm();
    renderTrip();
    show('view-trip');
    window.scrollTo(0, 0);
  }

  $('back').onclick = openTrips;

  function renderTrip() {
    $('trip-title').textContent = trip().name;
    renderMembers();
    renderExpenses();
    renderSettlement();
    if (!$('expense-form').hidden) syncFormMembers();
  }

  const memberError = (errors) => { $('member-error').textContent = errors.name; };

  function renderMembers() {
    $('member-list').replaceChildren(...trip().members.map((m) => (m.id === renamingId ? renameRow(m) : memberRow(m))));
  }

  function memberRow(member) {
    return el('li', {},
      el('span', { className: 'main', textContent: member.name }),
      el('div', { className: 'actions' },
        button('改名', () => {
          renamingId = member.id;
          $('member-error').textContent = '';
          renderMembers();
          $('rename-input').select();
        }),
        button('刪除', () => {
          $('member-error').textContent = '';
          if (apply(store.deleteMember(tripId, member.id), memberError)) renderTrip();
        }, 'danger')));
  }

  function renameRow(member) {
    const input = el('input', { id: 'rename-input', value: member.name, maxLength: 30, autocomplete: 'off' });
    input.setAttribute('aria-label', `${member.name} 的新名稱`);
    const finish = () => {
      renamingId = null;
      $('member-error').textContent = '';
      renderTrip();
    };
    const form = el('form', { noValidate: true },
      el('div', { className: 'row' }, input, el('button', { textContent: '儲存' }), button('取消', finish)));
    form.onsubmit = (event) => {
      event.preventDefault();
      if (apply(store.renameMember(tripId, member.id, input.value), memberError)) finish();
    };
    return el('li', {}, form);
  }

  $('member-name').oninput = () => { $('member-error').textContent = ''; };

  $('member-form').onsubmit = (event) => {
    event.preventDefault();
    $('member-error').textContent = '';
    if (!apply(store.addMember(tripId, $('member-name').value), memberError)) return;
    $('member-name').value = '';
    renderTrip();
    $('member-name').focus();
  };

  // ---- Expenses ----

  function renderExpenses() {
    const { members, expenses } = trip();
    const names = new Map(members.map((m) => [m.id, m.name]));
    const formOpen = !$('expense-form').hidden;
    $('expense-total').textContent = money(Calc.total(expenses));
    $('need-members').hidden = members.length > 0;
    $('expense-add').hidden = members.length === 0 || formOpen;
    $('expenses-empty').hidden = expenses.length > 0;
    $('expense-list').replaceChildren(...[...expenses].reverse().map((e) => {
      const shares = Calc.sharesOf(e, members).map((s) => `${names.get(s.id)}：${money(s.amount)}`).join('、');
      return el('li', {},
        el('div', { className: 'main' },
          el('strong', { textContent: e.title }),
          el('span', { className: 'sub', textContent: `${names.get(e.payerId)} 先付` }),
          el('span', { className: 'sub', textContent: `${e.shares ? '各自付' : '平均分'}・${shares}` })),
        el('span', { className: 'amount', textContent: money(e.amount) }),
        el('div', { className: 'actions' },
          button('編輯', () => openExpenseForm(e)),
          button('刪除', () => {
            if (!confirm(`確定刪除「${e.title}」${money(e.amount)}？`)) return;
            if (!apply(store.deleteExpense(tripId, e.id))) return;
            if (editingId === e.id) closeExpenseForm();
            renderTrip();
          }, 'danger')));
    }));
  }

  function clearExpenseErrors() {
    for (const field of EXPENSE_FIELDS) $(`error-${field}`).textContent = '';
    clearShareErrors();
  }

  function clearShareErrors() {
    $('error-shares').textContent = '';
    for (const field of shareFields()) field.removeAttribute('aria-invalid');
  }

  // Omit expense to add a new one.
  function openExpenseForm(expense) {
    editingId = expense ? expense.id : null;
    clearExpenseErrors();
    $('expense-form-title').textContent = expense ? '編輯支出' : '新增支出';
    $('expense-title').value = expense ? expense.title : '';
    $('expense-amount').value = expense ? String(expense.amount) : '';
    const everyone = trip().members.map((m) => m.id);
    fillFormMembers(
      expense ? expense.payerId : '',
      expense ? expense.participantIds : everyone,
      (expense && expense.shares) || {});
    setMode(Boolean(expense && expense.shares));
    $('expense-form').hidden = false;
    $('expense-add').hidden = true;
    $('expense-title').focus();
  }

  function closeExpenseForm() {
    editingId = null;
    $('expense-form').hidden = true;
  }

  const participantBoxes = () => [...$('expense-participants').querySelectorAll('input')];

  const shareFields = () => [...$('expense-shares').querySelectorAll('input')];
  const shareTexts = () => Object.fromEntries(shareFields().map((f) => [f.dataset.memberId, f.value]));

  // Both sections stay filled in while hidden, so switching back loses nothing.
  function setMode(custom) {
    $('mode-even').checked = !custom;
    $('mode-custom').checked = custom;
    $('split-even').hidden = custom;
    $('split-custom').hidden = !custom;
  }

  function renderShareStatus() {
    const filled = shareFields().reduce((sum, f) => sum + (Store.parseAmount(f.value) || 0), 0);
    const amount = Store.parseAmount($('expense-amount').value);
    let gap = '';
    if (amount > filled) gap = `，還差 ${money(amount - filled)}`;
    else if (amount > 0 && amount < filled) gap = `，超過 ${money(filled - amount)}`;
    else if (amount > 0) gap = '，金額剛好';
    $('share-status').textContent = `已填 ${money(filled)}${gap}`;
  }

  // sharesById holds what each amount field should show; members without an entry are blank.
  function fillFormMembers(payerId, checkedIds, sharesById) {
    const { members } = trip();
    $('expense-payer').replaceChildren(
      el('option', { value: '', textContent: '請選擇' }),
      ...members.map((m) => el('option', { value: m.id, textContent: m.name })));
    $('expense-payer').value = members.some((m) => m.id === payerId) ? payerId : '';
    $('expense-participants').replaceChildren(...members.map((m) =>
      el('label', {},
        el('input', { type: 'checkbox', value: m.id, checked: checkedIds.includes(m.id) }),
        el('span', { textContent: m.name }))));
    $('expense-shares').replaceChildren(...members.map((m) => {
      const field = el('input', { inputMode: 'numeric', autocomplete: 'off', value: sharesById[m.id] ?? '' });
      field.dataset.memberId = m.id;
      return el('label', { className: 'share' }, el('span', { textContent: m.name }), field);
    }));
    renderShareStatus();
  }

  // Members changed while the form is open: keep choices, and include newcomers in a new expense.
  function syncFormMembers() {
    const boxes = participantBoxes();
    const known = boxes.map((b) => b.value);
    const checked = boxes.filter((b) => b.checked).map((b) => b.value);
    const newcomers = editingId ? [] : trip().members.map((m) => m.id).filter((id) => !known.includes(id));
    fillFormMembers($('expense-payer').value, [...checked, ...newcomers], shareTexts());
  }

  $('expense-add').onclick = () => openExpenseForm();

  $('mode-even').onchange = () => setMode(false);
  $('mode-custom').onchange = () => setMode(true);

  $('expense-shares').oninput = () => {
    clearShareErrors();
    renderShareStatus();
  };

  $('expense-amount').oninput = () => {
    clearShareErrors();
    renderShareStatus();
  };

  $('expense-cancel').onclick = () => {
    closeExpenseForm();
    renderExpenses();
  };

  $('expense-form').onsubmit = (event) => {
    event.preventDefault();
    clearExpenseErrors();
    const result = store.saveExpense(tripId, {
      title: $('expense-title').value,
      amount: $('expense-amount').value,
      payerId: $('expense-payer').value,
      participantIds: participantBoxes().filter((b) => b.checked).map((b) => b.value),
      shareTexts: $('mode-custom').checked ? shareTexts() : undefined,
    }, editingId);
    const saved = apply(result, (errors) => {
      for (const [field, message] of Object.entries(errors)) $(`error-${field}`).textContent = message;
      if (!errors.shares) return;
      for (const f of shareFields()) if (Number.isNaN(Store.parseAmount(f.value))) f.setAttribute('aria-invalid', 'true');
    });
    if (!saved) return;
    closeExpenseForm();
    renderTrip();
  };

  // ---- Settlement ----

  function renderSettlement() {
    const { members, expenses } = trip();
    const names = new Map(members.map((m) => [m.id, m.name]));
    const balances = Calc.balances(members, expenses);
    const transfers = Calc.transfers(balances);
    $('settle-empty').hidden = expenses.length > 0;
    $('settle-result').hidden = expenses.length === 0;
    $('settle-even').hidden = transfers.length > 0;
    $('transfer-list').replaceChildren(...transfers.map((t) =>
      el('li', {},
        el('span', { className: 'main', textContent: `${names.get(t.from)} 給 ${names.get(t.to)}` }),
        el('span', { className: 'amount', textContent: money(t.amount) }))));
    $('balance-rows').replaceChildren(...balances.map((b) =>
      el('tr', {}, ...[names.get(b.id), number(b.paid), number(b.owed), signed(b.net)]
        .map((text) => el('td', { textContent: text })))));
  }

  // ---- Start ----

  $('banner-close').onclick = () => showBanner('');

  $('reset').onclick = () => {
    if (!confirm('確定清除？原本的旅行紀錄將無法復原。')) return;
    if (apply(store.reset())) openTrips();
  };

  const loaded = store.load();
  if (loaded.code === 'corrupt') {
    show('view-corrupt');
  } else {
    if (loaded.ok) data = loaded.data;
    else showBanner(loaded.message);
    openTrips();
  }
})();
