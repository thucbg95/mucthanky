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
  const dialog = document.getElementById('activation-confirm');
  const nameDialog = document.getElementById('activation-name-dialog');
  const nameForm = document.getElementById('activation-name-form');
  const nameError = document.getElementById('activation-name-error');
  const saveName = nameForm.querySelector('button[type=submit]');
  let editingCode = '';
  let devices = [];
  let approvedPage = 1;
  let pendingPage = 1, sort = 'desc', requestId = 0;
  const search = document.getElementById('activation-search');
  const modelFilter = document.getElementById('activation-model');
  const durationFilter = document.getElementById('activation-filter-duration');
  const pageSize = document.getElementById('activation-page-size');
  const date = new Intl.DateTimeFormat('vi-VN', {dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'});
  async function read(url, options) {
    const response = await fetch(url, {cache:'no-store', ...options});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Không xử lý được yêu cầu.');
    return data;
  }
  function pagination(kind, page, pages, total, size) {
    const count = document.getElementById('activation-' + kind + '-count');
    count.textContent = total ? `Hiển thị ${(page-1)*size+1}–${Math.min(page*size,total)} trong ${total} máy · Trang ${page}/${pages} (${size} máy/trang)` : 'Không có thiết bị phù hợp.';
    const nav = document.getElementById(kind === 'approved' ? 'activation-pagination' : 'activation-pending-pagination');
    nav.replaceChildren();
    nav.hidden = pages <= 1;
    const button = (label, target, disabled = false) => {
      const item = document.createElement('button');
      item.type = 'button'; item.className = 'btn small'; item.textContent = label; item.disabled = disabled;
      if (target === page && /^\d+$/.test(label)) item.setAttribute('aria-current','page');
      item.addEventListener('click', () => refresh(kind === 'approved' ? target : approvedPage, kind === 'pending' ? target : pendingPage).catch(error => { status.textContent = error.message; }));
      nav.append(item);
    };
    button('Trang trước',page-1,page===1);
    const numbers = [...new Set([1,page-1,page,page+1,pages])].filter(n => n>=1 && n<=pages).sort((a,b)=>a-b);
    numbers.forEach((n,i) => { if (i && n-numbers[i-1]>1) { const gap=document.createElement('span'); gap.textContent='…'; nav.append(gap); } button(String(n),n); });
    button('Trang sau',page+1,page===pages);
  }
  async function refresh(page = approvedPage, pendingRequestedPage = pendingPage) {
    const id = ++requestId;
    const params = new URLSearchParams({approvedPage:page,pendingPage:pendingRequestedPage,pageSize:pageSize.value,q:search.value.trim(),model:modelFilter.value,duration:durationFilter.value,sort});
    const data = await read(api + '?' + params);
    if (id !== requestId) return;
    const {pending, approved} = data;
    devices = pending;
    approvedPage = data.approvedPage;
    pendingPage = data.pendingPage;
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
    pagination('approved',approvedPage,data.approvedPages,data.approvedTotal,data.pageSize);
    pagination('pending',pendingPage,data.pendingPages,data.pendingTotal,data.pageSize);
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
    if (!devices.length) list.textContent = 'Không có yêu cầu phù hợp.';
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
  let searchTimer;
  const filter = () => { ++requestId; clearTimeout(searchTimer); searchTimer = setTimeout(() => refresh(1,1).catch(error => { status.textContent = error.message; }),250); };
  search.addEventListener('input',filter);
  for (const input of [modelFilter,durationFilter,pageSize]) input.addEventListener('change',filter);
  for (const button of document.querySelectorAll('[data-activation-sort]')) button.addEventListener('click', () => {
    sort = button.dataset.activationSort;
    for (const item of document.querySelectorAll('[data-activation-sort]')) item.setAttribute('aria-pressed',String(item===button));
    filter();
  });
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
      await refresh(1,1);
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
