// Rendering and events. User text only ever reaches the page through textContent or value.
(() => {
  const store = Store.create(() => window.localStorage);
  const $ = (id) => document.getElementById(id);
  const EXPENSE_FIELDS = ['title', 'amount', 'payer', 'participants', 'shares'];
  const TABS = ['expenses', 'settle', 'members'];
  const AVATAR_COLORS = 8; // .avatar-0 to .avatar-7 in style.css

  let data = { version: 1, trips: [] };
  let tripId = null;
  let tab = null;
  let scrollByTab = {};
  let renamingId = null; // member shown in the member sheet
  let editingId = null; // expense shown in the expense sheet; null while adding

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
  const span = (className, text = '') => el('span', { className, textContent: text });

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.append(use);
    return svg;
  }

  // First whole character, so an emoji is not cut in half.
  function initial(name) {
    if (!Intl.Segmenter) return Array.from(name)[0];
    return new Intl.Segmenter('zh-Hant').segment(name)[Symbol.iterator]().next().value.segment;
  }

  // Decorative: the full name is always shown next to it. The letter is drawn by CSS.
  function avatar(member, members) {
    const node = span(`avatar avatar-${members.indexOf(member) % AVATAR_COLORS}`);
    node.dataset.letter = initial(member.name);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  function showBanner(message) {
    $('banner-text').textContent = message;
    $('banner').hidden = !message;
  }

  function show(view) {
    closeSheet();
    for (const id of ['view-trips', 'view-trip', 'view-corrupt']) $(id).hidden = id !== view;
    $('dock').hidden = view !== 'view-trip';
  }

  // ---- Sheets ----

  let openerKey = null; // data-key of the control that opened the sheet
  let untouched = ''; // field values when it opened

  const fieldValues = (dialog) => JSON.stringify([...dialog.querySelectorAll('input, select')]
    .map((f) => (f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.value)));

  // A modal sheet covers the page, so the notices move into it while it is open.
  function openSheet(dialog, key, focusTarget) {
    openerKey = key;
    dialog.prepend($('notices'));
    dialog.showModal();
    dialog.querySelector('.sheet-body').scrollTop = 0;
    focusTarget.focus();
    untouched = fieldValues(dialog);
  }

  function closeSheet() {
    const dialog = document.querySelector('dialog[open]');
    if (dialog) dialog.close();
    afterClose();
  }

  // Also runs when the browser closes the sheet by itself, so it must be safe to repeat.
  function afterClose() {
    if (openerKey === null) return;
    const opener = document.querySelector(`[data-key="${CSS.escape(openerKey)}"]`);
    openerKey = null;
    editingId = null;
    renamingId = null;
    document.body.prepend($('notices'));
    const target = opener && opener.checkVisibility() ? opener : $(`tab-${tab}`);
    if (target) target.focus({ preventScroll: true });
  }

  function dismissSheet() {
    const dialog = document.querySelector('dialog[open]');
    if (fieldValues(dialog) !== untouched && !confirm('放棄尚未儲存的內容？')) return;
    closeSheet();
  }

  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('cancel', (event) => { // Esc or the system back gesture
      if (!event.cancelable) return; // the browser insists; handled below
      event.preventDefault();
      dismissSheet();
    });
    // The browser may close a sheet without asking. The fields are still filled in, so it can be reopened.
    dialog.addEventListener('close', () => {
      if (openerKey === null || document.querySelector('dialog[open]')) return;
      if (fieldValues(dialog) !== untouched && !confirm('放棄尚未儲存的內容？')) dialog.showModal();
      else afterClose();
    });
  }

  // Keep the sheet above the on-screen keyboard where the browser does not resize the page for it.
  if (window.visualViewport) {
    const fit = () => {
      const { height, offsetTop, scale } = window.visualViewport;
      if (scale !== 1) return;
      const covered = Math.max(0, window.innerHeight - height - offsetTop);
      document.documentElement.style.setProperty('--visible', `${height}px`);
      document.documentElement.style.setProperty('--covered', `${covered}px`);
    };
    window.visualViewport.addEventListener('resize', fit);
    window.visualViewport.addEventListener('scroll', fit);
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
      const gone = (editingId && !trip().expenses.some((e) => e.id === editingId)) ||
        (renamingId && !trip().members.some((m) => m.id === renamingId));
      renderTrip();
      if (gone) closeSheet();
    } else {
      openTrips();
    }
  }

  // ---- Trip list ----

  function openTrips() {
    tripId = null;
    tab = null;
    renderTrips();
    show('view-trips');
    window.scrollTo(0, 0);
  }

  function renderTrips() {
    $('trips-empty').hidden = data.trips.length > 0;
    $('trip-list').replaceChildren(...data.trips.map((t) => {
      const open = button('', () => openTrip(t.id), 'item');
      const text = span('main');
      text.append(
        el('strong', { textContent: t.name }),
        span('sub', `${t.members.length} 人・${money(Calc.total(t.expenses))}`));
      const faces = span('faces');
      faces.append(...t.members.slice(0, 4).map((m) => avatar(m, t.members)));
      open.append(text, faces, icon('next'));
      const remove = button('', () => {
        if (!confirm(`確定刪除「${t.name}」？其中的成員和支出都會刪除，無法復原。`)) return;
        if (apply(store.deleteTrip(t.id))) renderTrips();
      }, 'plain danger');
      remove.setAttribute('aria-label', `刪除「${t.name}」`);
      remove.append(icon('trash'));
      return el('li', { className: 'with-action' }, open, remove);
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
    $('member-name').value = '';
    $('member-error').textContent = '';
    $('trip-name-error').textContent = '';
    tab = null;
    scrollByTab = {};
    renderTrip();
    show('view-trip');
    selectTab(trip().members.length ? 'expenses' : 'members');
  }

  function selectTab(name) {
    if (tab) scrollByTab[tab] = window.scrollY;
    tab = name;
    for (const t of TABS) {
      $(`panel-${t}`).hidden = t !== name;
      $(`tab-${t}`).setAttribute('aria-selected', String(t === name));
      $(`tab-${t}`).tabIndex = t === name ? 0 : -1;
    }
    updateAddButton();
    window.scrollTo(0, scrollByTab[name] || 0);
  }

  function updateAddButton() {
    $('expense-add').hidden = tab !== 'expenses' || trip().members.length === 0;
  }

  for (const t of TABS) $(`tab-${t}`).onclick = () => selectTab(t);

  $('tabs').onkeydown = (event) => {
    const last = TABS.length - 1;
    const at = TABS.indexOf(tab);
    const next = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(TABS[next]);
    $(`tab-${tab}`).focus();
  };

  $('go-members').onclick = () => {
    selectTab('members');
    $('member-name').focus();
  };

  $('back').onclick = openTrips;

  function renderTrip() {
    $('trip-title').textContent = trip().name;
    renderMembers();
    renderExpenses();
    renderSettlement();
    if ($('expense-dialog').open) syncFormMembers();
  }

  const memberError = (errors) => { $('member-error').textContent = errors.name; };

  function renderMembers() {
    const { members } = trip();
    $('members-empty').hidden = members.length > 0;
    $('member-list').replaceChildren(...members.map((m) => {
      const item = button('', () => openMember(m), 'item');
      item.dataset.key = `member-${m.id}`;
      item.append(avatar(m, members), span('main', m.name), icon('next'));
      return el('li', {}, item);
    }));
  }

  function openMember(member) {
    renamingId = member.id;
    $('rename-input').value = member.name;
    $('rename-error').textContent = '';
    openSheet($('member-dialog'), `member-${member.id}`, $('member-dialog-title'));
  }

  const renameError = (errors) => { $('rename-error').textContent = errors.name; };

  $('rename-input').oninput = () => { $('rename-error').textContent = ''; };
  $('member-cancel').onclick = dismissSheet;

  $('rename-form').onsubmit = (event) => {
    event.preventDefault();
    if (!apply(store.renameMember(tripId, renamingId, $('rename-input').value), renameError)) return;
    renderTrip();
    closeSheet();
  };

  $('member-delete').onclick = () => {
    if (!apply(store.deleteMember(tripId, renamingId), renameError)) return;
    renderTrip();
    closeSheet();
  };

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
    const byId = new Map(members.map((m) => [m.id, m]));
    $('expense-total').textContent = money(Calc.total(expenses));
    $('trip-counts').textContent = `${members.length} 人・${expenses.length} 筆`;
    $('need-members').hidden = members.length > 0;
    $('expenses-empty').hidden = expenses.length > 0 || members.length === 0;
    updateAddButton();
    $('expense-list').replaceChildren(...[...expenses].reverse().map((e) => {
      const shares = Calc.sharesOf(e, members).map((s) => `${names.get(s.id)}：${money(s.amount)}`).join('、');
      const item = button('', () => openExpense(e), 'item');
      item.dataset.key = `expense-${e.id}`;
      const text = span('main');
      text.append(el('strong', { textContent: e.title }), span('sub', `${names.get(e.payerId)} 先付`));
      item.append(
        avatar(byId.get(e.payerId), members), text, span('amount', money(e.amount)), icon('next'),
        span('sub shares', `${e.shares ? '各自付' : '平均分'}・${shares}`));
      return el('li', {}, item);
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
  function openExpense(expense) {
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
    $('expense-delete').hidden = !expense;
    // Editing often means just looking, so do not bring up the keyboard for it.
    openSheet(
      $('expense-dialog'),
      expense ? `expense-${expense.id}` : 'add',
      expense ? $('expense-form-title') : $('expense-title'));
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
        avatar(m, members),
        el('span', { textContent: m.name }))));
    $('expense-shares').replaceChildren(...members.map((m) => {
      const field = el('input', { inputMode: 'numeric', autocomplete: 'off', value: sharesById[m.id] ?? '' });
      field.dataset.memberId = m.id;
      return el('label', { className: 'share' }, avatar(m, members), el('span', { textContent: m.name }), field);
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

  $('expense-add').onclick = () => openExpense();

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

  $('expense-cancel').onclick = dismissSheet;

  $('expense-delete').onclick = () => {
    const expense = trip().expenses.find((e) => e.id === editingId);
    if (!confirm(`確定刪除「${expense.title}」${money(expense.amount)}？`)) return;
    if (!apply(store.deleteExpense(tripId, editingId))) return;
    renderTrip();
    closeSheet();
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
    if (!saved) {
      const first = document.querySelector('#expense-form .error:not(:empty)');
      if (first) first.scrollIntoView({ block: 'center' });
      return;
    }
    renderTrip();
    closeSheet();
  };

  // ---- Settlement ----

  function renderSettlement() {
    const { members, expenses } = trip();
    const byId = new Map(members.map((m) => [m.id, m]));
    const balances = Calc.balances(members, expenses);
    const transfers = Calc.transfers(balances);
    const person = (id) => {
      const node = span('person');
      node.append(avatar(byId.get(id), members), span('', byId.get(id).name));
      return node;
    };
    $('settle-empty').hidden = expenses.length > 0;
    $('settle-result').hidden = expenses.length === 0;
    $('settle-even').hidden = transfers.length > 0;
    $('transfer-list').replaceChildren(...transfers.map((t) => {
      const gives = span('gives', '給');
      gives.append(icon('arrow'));
      const people = span('people');
      people.append(person(t.from), gives, person(t.to));
      return el('li', { className: 'item' }, people, span('amount', money(t.amount)));
    }));
    $('balance-list').replaceChildren(...balances.map((b) => {
      const text = span('main');
      text.append(
        el('strong', { textContent: byId.get(b.id).name }),
        span('sub', `已付 ${number(b.paid)}・應付 ${number(b.owed)}`));
      const net = span('net');
      net.append(span('sub', '差額'), span(`amount ${b.net < 0 ? 'owes' : 'gets'}`, signed(b.net)));
      return el('li', { className: 'item' }, avatar(byId.get(b.id), members), text, net);
    }));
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
