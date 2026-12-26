const form = document.getElementById('xgimi-release-form');
const picker = document.getElementById('xgimi-release-file');
const status = document.getElementById('xgimi-release-status');
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  status.textContent = 'Đang lưu khóa phát hành…';
  try {
    const file = picker.files[0];
    if (!file || file.size > 4096) throw new Error('Tệp khóa không hợp lệ.');
    const payload = JSON.parse(await file.text());
    const response = await fetch('/api/admin/xgimi-beta', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Chưa mở được tải bản beta.');
    picker.value = '';
    status.textContent = 'Đã mở tải. Chỉ máy có Active còn hiệu lực mới nhận được khóa mở gói.';
  } catch (error) {
    status.textContent = error.message;
  } finally { button.disabled = false; }
});
