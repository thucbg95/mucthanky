(() => {
  const models = {'rs-pro-2':'RS Pro 2','z7x':'Z7X','z7x-highlight':'Z7X Highlight','rs-20-ultra':'RS 20 Ultra'};
  const status = document.getElementById('activation-status');
  const form = document.getElementById('activation-form');
  const panel = document.getElementById('activation-panel');
  const list = document.getElementById('activation-list');
  const days = form.elements.days;
  const submit = form.querySelector('button');
  const api = '/api/admin/activation';
  let devices = [];
  const date = new Intl.DateTimeFormat('vi-VN', {dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'});
  async function read(url, options) {
    const response = await fetch(url, {cache:'no-store', ...options});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Không xử lý được yêu cầu.');
    return data;
  }
  async function refresh() {
    ({devices} = await read(api));
    list.replaceChildren();
    for (const device of devices) {
      const row = document.createElement('article');
      row.className = 'admin-comment-card';
      const label = document.createElement('strong');
      label.textContent = models[device.model] || device.model;
      const text = document.createElement('p');
      const state = !device.approved ? 'Chờ duyệt' : device.expires === null ? 'Vĩnh viễn'
        : device.expires * 1000 <= Date.now() ? 'Đã hết hạn' : 'Đến ' + date.format(device.expires * 1000);
      text.textContent = device.code + ' · ' + state;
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
      const duration = days.disabled ? 'vĩnh viễn' : days.value + ' ngày';
      if (!window.confirm('Duyệt ' + (models[device.model] || device.model) + ' ' + code + ' ' + duration + '?')) return;
      const result = await read(api, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,days:days.disabled?null:Number(days.value)})});
      status.textContent = 'Đã duyệt ' + (models[result.model] || result.model) + '.';
      await refresh();
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; }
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
