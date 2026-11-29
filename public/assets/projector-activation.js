(() => {
  const models = {'rs-pro-2':'RS Pro 2','z7x':'Z7X','z7x-highlight':'Z7X Highlight','rs-20-ultra':'RS 20 Ultra'};
  const status = document.getElementById('activation-status');
  const form = document.getElementById('activation-form');
  const panel = document.getElementById('activation-panel');
  const list = document.getElementById('activation-list');
  const days = form.elements.days;
  const submit = form.querySelector('button');
  const api = '/api/admin/activation';
  const approvedRows = document.getElementById('activation-approved');
  const previous = document.getElementById('activation-prev');
  const next = document.getElementById('activation-next');
  const dialog = document.getElementById('activation-confirm');
  const nameDialog = document.getElementById('activation-name-dialog');
  const nameForm = document.getElementById('activation-name-form');
  const nameError = document.getElementById('activation-name-error');
  const saveName = nameForm.querySelector('button[type=submit]');
  let editingCode = '';
  let devices = [];
  let approvedPage = 1;
  const date = new Intl.DateTimeFormat('vi-VN', {dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'});
  async function read(url, options) {
    const response = await fetch(url, {cache:'no-store', ...options});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Không xử lý được yêu cầu.');
    return data;
  }
  async function refresh(page = approvedPage) {
    const {pending, approved, hasMoreApproved} = await read(api + '?approvedPage=' + page);
    devices = pending;
    approvedPage = page;
    approvedRows.replaceChildren(...approved.map(device => {
      const row = document.createElement('tr');
      const state = device.expires === null ? 'Vĩnh viễn' : device.expires * 1000 <= Date.now() ? 'Đã hết hạn' : 'Đến ' + date.format(device.expires * 1000);
      for (const value of [device.code, models[device.model] || device.model, device.customer_name || '—', state]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      const actionCell = document.createElement('td');
      actionCell.className = 'activation-action-cell';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn small';
      edit.textContent = 'Sửa tên';
      edit.setAttribute('aria-label','Sửa tên khách hàng cho mã ' + device.code);
      edit.addEventListener('click', () => {
        editingCode = device.code;
        nameForm.elements.customerName.value = device.customer_name || '';
        document.getElementById('activation-name-device').textContent = (models[device.model] || device.model) + ' · ' + device.code;
        nameError.textContent = '';
        nameDialog.showModal();
      });
      actionCell.append(edit);
      row.append(actionCell);
      return row;
    }));
    document.getElementById('activation-approved-table').hidden = !approved.length;
    document.getElementById('activation-approved-empty').hidden = Boolean(approved.length);
    document.getElementById('activation-pagination').hidden = page === 1 && !hasMoreApproved;
    previous.disabled = page === 1;
    next.disabled = !hasMoreApproved;
    list.replaceChildren();
    for (const device of devices) {
      const row = document.createElement('article');
      row.className = 'admin-comment-card';
      const label = document.createElement('strong');
      label.textContent = models[device.model] || device.model;
      const text = document.createElement('p');
      text.textContent = device.code;
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'btn small';
      choose.textContent = 'Chọn mã';
      choose.addEventListener('click', () => { form.elements.code.value = device.code; form.elements.duration.focus(); });
      row.append(label, text, choose);
      list.append(row);
    }
    if (!devices.length) list.textContent = 'Chưa có yêu cầu.';
  }
  document.getElementById('activation-name-cancel').addEventListener('click', () => nameDialog.close());
  nameForm.addEventListener('submit', async event => {
    event.preventDefault();
    saveName.disabled = true;
    nameError.textContent = '';
    try {
      await read(api,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'rename',code:editingCode,customerName:nameForm.elements.customerName.value})});
      nameDialog.close();
      status.textContent = 'Đã lưu tên khách hàng.';
      await refresh();
    } catch (error) {
      (nameDialog.open ? nameError : status).textContent = error.message;
    } finally { saveName.disabled = false; }
  });
  function confirmApproval(message) {
    document.getElementById('activation-confirm-copy').textContent = message;
    dialog.returnValue = '';
    return new Promise(resolve => {
      dialog.showModal();
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'approve'), {once:true});
    });
  }
  for (const [button, step] of [[previous,-1],[next,1]]) {
    button.addEventListener('click', async () => {
      try { await refresh(approvedPage + step); }
      catch (error) { status.textContent = error.message; }
    });
  }
  form.elements.duration.addEventListener('change', () => {
    days.disabled = form.elements.duration.value !== 'days';
    document.getElementById('activation-days-label').hidden = days.disabled;
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const code = form.elements.code.value.toUpperCase();
    submit.disabled = true;
    try {
      const device = devices.find(item => item.code === code) || (await read(api + '?code=' + encodeURIComponent(code))).devices[0];
      if (!device) throw new Error('Không tìm thấy mã yêu cầu.');
      const customerName = form.elements.customerName.value.trim();
      const requestedDays = days.disabled ? null : Number(days.value);
      const duration = requestedDays === null ? 'vĩnh viễn' : requestedDays + ' ngày';
      if (!await confirmApproval('Duyệt ' + (models[device.model] || device.model) + ' · ' + code + ' · ' + duration + (customerName ? ' · ' + customerName : '') + '?')) return;
      const result = await read(api, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,days:requestedDays,customerName})});
      status.textContent = 'Đã duyệt ' + (models[result.model] || result.model) + '.';
      form.elements.code.value = '';
      form.elements.customerName.value = '';
      await refresh(1);
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; submit.focus(); }
  });
  (async () => {
    try {
      const session = await read('/api/admin/owner-session');
      if (!session.authenticated) { status.textContent = 'Hãy đăng nhập ở trang quản trị website rồi quay lại.'; return; }
      await refresh();
      panel.hidden = false;
      status.textContent = 'Chọn đúng mã trên máy chiếu của khách.';
    } catch (error) { status.textContent = error.message; }
  })();
})();
