(() => {
  const models = {'rs-pro-2':'RS Pro 2','z7x':'Z7X','z7x-highlight':'Z7X Highlight','rs-20-ultra':'RS 20 Ultra','rs-20-pro-max':'RS 20 Pro Max','play-3':'Play 3','h3s-new':'H3S New (XM13D)','rs-10-pro':'RS 10 Pro (XM03M)','rs-10-plus':'RS 10 Plus (XM08M)'};
  const status = document.getElementById('activation-status');
  const form = document.getElementById('activation-form');
  const expiryDialog = document.getElementById('activation-duration-dialog');
  const expiryForm = document.getElementById('activation-duration-form');
  const expiryDays = expiryForm.elements.days;
  const expiryLabel = document.getElementById('activation-edit-days-label');
  const expiryError = document.getElementById('activation-duration-error');
  const expirySave = expiryForm.querySelector('button[type="submit"]');
  let expiryCode = '';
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
  const eventDate = new Intl.DateTimeFormat('vi-VN', {
    day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',
    hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'
  });
  function eventTime(seconds) {
    if (!Number.isSafeInteger(seconds) || seconds <= 0) return document.createTextNode('—');
    const value = new Date(seconds * 1000);
    const parts = Object.fromEntries(eventDate.formatToParts(value).map(part => [part.type,part.value]));
    const time = document.createElement('time');
    time.dateTime = value.toISOString();
    time.textContent = parts.hour + ':' + parts.minute + ' ' + parts.day + '/' + parts.month + '/' + parts.year;
    return time;
  }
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
      const state = device.locked ? 'Đã khóa' : device.expires === null ? 'Vĩnh viễn' : device.expires * 1000 <= Date.now() ? 'Đã hết hạn' : 'Đến ' + date.format(device.expires * 1000);
      for (const value of [device.code, device.machine_name || models[device.model] || device.model, device.customer_name || '—', eventTime(device.created), eventTime(device.approved), state]) {
        const cell = document.createElement('td');
        cell.append(value);
        if (value instanceof HTMLTimeElement) cell.className = 'activation-time-cell';
        row.append(cell);
      }
      const actionCell = document.createElement('td');
      actionCell.className = 'activation-action-cell';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn small';
      edit.textContent = 'Sửa tên';
      edit.setAttribute('aria-label','Sửa tên máy và khách hàng cho mã ' + device.code);
      edit.addEventListener('click', () => {
        editingCode = device.code;
        nameForm.elements.customerName.value = device.customer_name || '';
        nameForm.elements.machineName.value = device.machine_name || '';
        document.getElementById('activation-name-device').textContent = (device.machine_name || models[device.model] || device.model) + ' · ' + device.code;
        nameError.textContent = '';
        nameDialog.showModal();
      });
      actionCell.append(edit, durationButton(device), lockButton(device), deleteButton(device));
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
      label.textContent = device.machine_name || models[device.model] || device.model;
      const text = document.createElement('p');
      text.textContent = device.code;
      const requested = document.createElement('p');
      requested.className = 'source-list';
      requested.append('Lúc gửi yêu cầu: ', eventTime(device.created));
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'btn small';
      choose.textContent = 'Chọn mã';
      choose.addEventListener('click', () => { form.elements.code.value = device.code; form.elements.duration.focus(); });
      row.append(label, text, requested, choose, deleteButton(device));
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
        body:JSON.stringify({action:'rename',code:editingCode,customerName:nameForm.elements.customerName.value,machineName:nameForm.elements.machineName.value})});
      nameDialog.close();
      status.textContent = 'Đã lưu tên máy và khách hàng.';
      await refresh();
    } catch (error) {
      (nameDialog.open ? nameError : status).textContent = error.message;
    } finally { saveName.disabled = false; }
  });
  function updateExpiryField() {
    expiryDays.disabled = expiryForm.elements.duration.value !== 'days';
    expiryLabel.hidden = expiryDays.disabled;
  }
  expiryForm.elements.duration.addEventListener('change', updateExpiryField);
  document.getElementById('activation-duration-cancel').addEventListener('click', () => expiryDialog.close());
  expiryForm.addEventListener('submit', async event => {
    event.preventDefault();
    expirySave.disabled = true;
    expiryError.textContent = '';
    try {
      await read(api,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'duration',code:expiryCode,days:expiryDays.disabled ? null : expiryDays.valueAsNumber})});
      expiryDialog.close();
      status.textContent = 'Đã lưu thời hạn kích hoạt.';
      await refresh();
    } catch (error) {
      (expiryDialog.open ? expiryError : status).textContent = error.message;
    } finally { expirySave.disabled = false; }
  });
  function durationButton(device) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn small';
    button.textContent = 'Sửa thời hạn';
    button.setAttribute('aria-label','Sửa thời hạn cho mã ' + device.code);
    button.addEventListener('click', () => {
      expiryCode = device.code;
      const permanent = device.expires === null;
      expiryForm.elements.duration.value = permanent ? 'permanent' : 'days';
      expiryDays.value = permanent || device.expires * 1000 <= Date.now()
        ? 30 : Math.min(3650, Math.ceil((device.expires * 1000 - Date.now()) / 86400000));
      document.getElementById('activation-duration-device').textContent =
        (device.machine_name || models[device.model] || device.model) + ' · ' + device.code + ' · ' +
        (permanent ? 'Vĩnh viễn' : 'Hết hạn ' + date.format(device.expires * 1000));
      expiryError.textContent = '';
      updateExpiryField();
      expiryDialog.showModal();
    });
    return button;
  }
  function lockButton(device) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn small';
    const label = device.locked ? 'Mở khóa' : 'Khóa';
    button.textContent = label;
    button.setAttribute('aria-label', label + ' máy ' + device.code);
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const detail = device.locked
          ? 'Máy có thể nhận lại giấy phép khi kết nối mạng.'
          : 'tvOS sẽ khóa khi lần xác minh online tiếp theo nhận được trạng thái này.';
        if (!await confirmAction(label + ' máy chiếu?', device.code + ' · ' + detail, label)) return;
        await read(api,{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({action:device.locked ? 'unlock' : 'lock',code:device.code})});
        status.textContent = (device.locked ? 'Đã mở khóa ' : 'Đã khóa ') + device.code + '.';
        await refresh();
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
    return button;
  }
  function deleteButton(device) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn small activation-delete';
    button.textContent = 'Xóa';
    button.setAttribute('aria-label','Xóa mã ' + device.code);
    button.addEventListener('click', async () => {
      const detail = device.approved
        ? 'tvOS hỗ trợ xác minh online sẽ khóa máy ở lần kiểm tra tiếp theo. Máy có thể gửi mã mới để duyệt lại.'
        : 'Máy vẫn đang gửi yêu cầu có thể xuất hiện lại với mã mới.';
      button.disabled = true;
      try {
        if (!await confirmAction('Xóa mã kích hoạt?', device.code + ' · ' + detail, 'Xóa mã')) return;
        await read(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',code:device.code})});
        status.textContent = 'Đã xóa mã ' + device.code + '.';
        await refresh();
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
    return button;
  }
  function confirmAction(title, message, buttonText) {
    document.getElementById('activation-confirm-title').textContent = title;
    document.getElementById('activation-confirm-submit').textContent = buttonText;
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
      if (!await confirmAction('Xác nhận kích hoạt', 'Duyệt ' + (device.machine_name || models[device.model] || device.model) + ' · ' + code + ' · ' + duration + (customerName ? ' · ' + customerName : '') + '?', 'Đồng ý duyệt')) return;
      const result = await read(api, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,days:requestedDays,customerName})});
      status.textContent = 'Đã duyệt ' + (models[result.model] || result.model) + '.';
      form.elements.code.value = '';
      form.elements.customerName.value = '';
      await refresh(1,1);
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; submit.focus(); }
  });
  const login = document.getElementById('activation-login');
  const signIn = document.getElementById('activation-signin');
  const sessionBar = document.getElementById('activation-session');
  const loginSubmit = login.querySelector('button[type=submit]');
  let widget;
  let captcha = '';
  function captchaState(value, message) {
    captcha = value;
    loginSubmit.disabled = !value;
    if (message) status.textContent = message;
  }
  async function openPanel() {
    signIn.hidden = true;
    sessionBar.hidden = false;
    await refresh();
    panel.hidden = false;
    status.textContent = 'Chọn đúng mã trên máy chiếu của khách.';
  }
  async function openLogin() {
    signIn.hidden = false;
    sessionBar.hidden = true;
    panel.hidden = true;
    status.textContent = 'Đăng nhập bằng tài khoản chủ website.';
    const config = await read('/config.json');
    if (!config.turnstileSiteKey) throw new Error('Chưa cấu hình xác minh chống spam.');
    window.mtkActivationTurnstileReady = () => {
      widget = window.turnstile.render('#activation-turnstile', {
        sitekey:config.turnstileSiteKey,
        action:'admin_login',
        theme:document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        size:window.matchMedia('(max-width:420px)').matches ? 'compact' : 'normal',
        callback:value => captchaState(value),
        'expired-callback':() => captchaState('','Xác minh đã hết hạn. Vui lòng xác minh lại.'),
        'error-callback':() => captchaState('','Không tải được xác minh chống spam.')
      });
    };
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=mtkActivationTurnstileReady&render=explicit';
    script.async = true;
    script.onerror = () => captchaState('','Không tải được xác minh chống spam.');
    document.head.append(script);
  }
  login.addEventListener('submit', async event => {
    event.preventDefault();
    if (!captcha) return;
    const token = captcha;
    captchaState('');
    try {
      await read('/api/admin/auth-token',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({username:login.elements.username.value.trim(),password:login.elements.password.value,turnstileToken:token})});
      login.reset();
      await openPanel();
    } catch (error) {
      status.textContent = error.message;
      if (!signIn.hidden && widget !== undefined) window.turnstile.reset(widget);
    }
  });
  const logout = document.getElementById('activation-logout');
  logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
      await read('/api/admin/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      location.reload();
    } catch (error) {
      status.textContent = error.message;
      logout.disabled = false;
    }
  });
  (async () => {
    try {
      const session = await read('/api/admin/owner-session');
      if (session.authenticated) await openPanel();
      else await openLogin();
    } catch (error) { status.textContent = error.message; }
  })();
})();
