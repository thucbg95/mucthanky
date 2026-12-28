import { deleteActivationWithTrialHistory } from './xgimi-installer.js';

const models = new Set(['rs-pro-2', 'z7x', 'z7x-highlight', 'rs-20-ultra','rs-20-pro-max','play-3','h3s-new','rs-10-pro','rs-10-plus']);
const utf8 = new TextEncoder();
const seconds = () => Math.floor(Date.now() / 1000);
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));

function ecdsaDer(raw) {
  const integer = bytes => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start++;
    const value = bytes.slice(start);
    const padding = value[0] & 128 ? [0] : [];
    return [2, padding.length + value.length, ...padding, ...value];
  };
  const parts = [...integer(raw.slice(0, 32)), ...integer(raw.slice(32))];
  return Uint8Array.of(48, parts.length, ...parts);
}

async function parse(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '') || !request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

export async function activationRoute({request, env, route, json, ownerSession, rate, b64url}) {
  const isDevice = route === 'activation/device';
  if (!isDevice && !await ownerSession(request, env)) return json({error:'Hãy đăng nhập bằng tài khoản chủ website.'}, 401);
  if (!env.ACTIVATION_SIGNING_KEY || !env.DB || !env.RATE_LIMIT_SALT) return json({error:'Dịch vụ kích hoạt chưa được cấu hình.'}, 503);
  // Upgrade older installations on an authenticated management request only.
  if (!isDevice) {
    const schema = await env.DB.prepare('PRAGMA table_info(projector_activations)').all();
    if (!schema.results.some(column => column.name === 'machine_name')) {
      try { await env.DB.prepare('ALTER TABLE projector_activations ADD COLUMN machine_name TEXT').run(); }
      catch (error) { if (!/duplicate column/i.test(String(error.message))) throw error; }
    }
  }

  if (route === 'admin/activation' && request.method === 'GET') {
    const code = new URL(request.url).searchParams.get('code');
    if (code !== null && !/^[A-F0-9]{16}$/.test(code)) return json({error:'Mã yêu cầu không hợp lệ.'}, 400);
    const columns = 'SELECT code, model, created, approved, expires, customer_name, machine_name, locked FROM projector_activations';
    if (code !== null) {
      const rows = await env.DB.prepare(columns + ' WHERE code=?').bind(code).all();
      return json({devices:rows.results});
    }
    const params = new URL(request.url).searchParams;
    const page = Number(params.get('approvedPage') || '1'), pendingPage = Number(params.get('pendingPage') || '1');
    const pageSize = Number(params.get('pageSize') || '20'), model = params.get('model') || '';
    const term = (params.get('q') || '').trim(), duration = params.get('duration') || '', sort = params.get('sort') || 'desc';
    if (![page,pendingPage].every(n => Number.isInteger(n) && n >= 1 && n <= 100000) ||
        ![10,20,50,100].includes(pageSize) || (model && !models.has(model)) || term.length > 100 ||
        !['','permanent','timed','expired'].includes(duration) || !['asc','desc'].includes(sort))
      return json({error:'Bộ lọc hoặc số trang không hợp lệ.'},400);
    const clauses = [], values = [];
    if (model) { clauses.push('model=?'); values.push(model); }
    if (term) { clauses.push('(instr(lower(code),lower(?))>0 OR instr(lower(customer_name),lower(?))>0 OR instr(lower(machine_name),lower(?))>0)'); values.push(term,term,term); }
    if (duration === 'permanent') clauses.push('approved IS NOT NULL AND expires IS NULL');
    if (duration === 'timed') { clauses.push('expires>?'); values.push(seconds()); }
    if (duration === 'expired') { clauses.push('expires<=?'); values.push(seconds()); }
    const suffix = clauses.length ? ' AND ' + clauses.join(' AND ') : '';
    const direction = sort === 'asc' ? 'ASC' : 'DESC';
    async function section(approved, requestedPage) {
      const where = ' WHERE approved IS ' + (approved ? 'NOT NULL' : 'NULL') + suffix;
      const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM projector_activations' + where).bind(...values).first();
      const total = Number(count.total), pages = Math.max(1,Math.ceil(total/pageSize)), current = Math.min(requestedPage,pages);
      const rows = await env.DB.prepare(columns + where + ' ORDER BY ' + (approved ? 'approved' : 'created') + ' ' + direction + ',code ' + direction + ' LIMIT ? OFFSET ?').bind(...values,pageSize,(current-1)*pageSize).all();
      return {rows:rows.results,total,page:current,pages};
    }
    const [pending, approved] = await Promise.all([section(false,pendingPage),section(true,page)]);
    return json({pending:pending.rows,approved:approved.rows,hasMoreApproved:approved.page<approved.pages,
      pendingTotal:pending.total,approvedTotal:approved.total,pendingPage:pending.page,approvedPage:approved.page,
      pendingPages:pending.pages,approvedPages:approved.pages,pageSize});
  }
  if (request.method !== 'POST') return json({error:'Phương thức không được hỗ trợ.'}, 405);
  if (!isDevice && request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Nguồn yêu cầu không hợp lệ.'}, 403);
  if (!await rate(env, request, isDevice ? 'projector-activation' : 'projector-approval', isDevice ? 240 : 30)) return json({error:'Quá nhiều yêu cầu. Vui lòng thử lại sau.'}, 429);
  const body = await parse(request);
  if (!body || typeof body !== 'object') return json({error:'Dữ liệu không hợp lệ.'}, 400);

  if (isDevice) {
    if (!models.has(body.model) || typeof body.publicKey !== 'string' || !/^[A-Za-z0-9_-]{100,150}$/.test(body.publicKey)) return json({error:'Thông tin thiết bị không hợp lệ.'}, 400);
    let publicKey;
    try {
      const key = await crypto.subtle.importKey('spki', decode(body.publicKey), {name:'ECDSA',namedCurve:'P-256'}, true, ['verify']);
      publicKey = await crypto.subtle.exportKey('spki', key);
    } catch { return json({error:'Khóa thiết bị không hợp lệ.'}, 400); }
    const fingerprint = hex(await crypto.subtle.digest('SHA-256', publicKey));
    const checking = body.action === 'check';
    if (!checking) {
      const created = seconds();
      await env.DB.prepare('INSERT INTO projector_activations (fingerprint,code,model,created) VALUES (?,?,?,?) ON CONFLICT(fingerprint) DO NOTHING')
        .bind(fingerprint,hex(crypto.getRandomValues(new Uint8Array(8))).toUpperCase(),body.model,created).run();
    }
    const device = await env.DB.prepare('SELECT code,model,license,expires,locked FROM projector_activations WHERE fingerprint=?').bind(fingerprint).first();
    if (!device && checking) return json({status:'revoked',serverTime:seconds(),license:null});
    if (!device || device.model !== body.model) return json({error:'Mẫu máy không khớp.'}, 409);
    const serverTime = seconds();
    const status = device.locked ? 'locked' : !device.license ? 'pending' : device.expires !== null && device.expires <= serverTime ? 'expired' : 'approved';
    return json({code:device.code,license:status === 'approved' ? device.license : null,serverTime,status});
  }

  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (body.action === 'lock' || body.action === 'unlock') {
    if (!/^[A-F0-9]{16}$/.test(code)) return json({error:'Mã yêu cầu không hợp lệ.'}, 400);
    const locked = body.action === 'lock' ? 1 : 0;
    const updated = await env.DB.prepare('UPDATE projector_activations SET locked=? WHERE code=? AND approved IS NOT NULL')
      .bind(locked,code).run();
    if (updated.meta.changes !== 1) return json({error:'Không tìm thấy máy đã duyệt.'}, 404);
    return json({code,locked:Boolean(locked)});
  }
  if (body.action === 'delete') {
    if (!/^[A-F0-9]{16}$/.test(code)) return json({error:'Mã yêu cầu không hợp lệ.'}, 400);
    const deleted = await deleteActivationWithTrialHistory(env.DB,code);
    if (deleted.meta.changes !== 1) return json({error:'Không tìm thấy mã yêu cầu.'}, 404);
    return json({code,deleted:true});
  }
  const days = body.days;
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim().normalize('NFC') : '';
  if ((body.customerName !== undefined && typeof body.customerName !== 'string') ||
      customerName.length > 100 || /[\p{Cc}]/u.test(customerName)) return json({error:'Tên khách hàng không hợp lệ.'}, 400);
  if (body.action === 'rename') {
    if (!/^[A-F0-9]{16}$/.test(code) || typeof body.customerName !== 'string') return json({error:'Thông tin sửa tên không hợp lệ.'}, 400);
    const machineName = typeof body.machineName === 'string' ? body.machineName.trim().normalize('NFC') : '';
    if (body.machineName !== undefined && (typeof body.machineName !== 'string' || machineName.length > 100 || /[\p{Cc}]/u.test(machineName))) return json({error:'Tên máy không hợp lệ.'},400);
    const updated = body.machineName === undefined
      ? await env.DB.prepare('UPDATE projector_activations SET customer_name=? WHERE code=? AND approved IS NOT NULL').bind(customerName || null,code).run()
      : await env.DB.prepare('UPDATE projector_activations SET customer_name=?,machine_name=? WHERE code=? AND approved IS NOT NULL').bind(customerName || null,machineName || null,code).run();
    if (updated.meta.changes !== 1) return json({error:'Không tìm thấy máy đã duyệt.'}, 404);
    return json({code,customerName});
  }
  if (!/^[A-F0-9]{16}$/.test(code) || !(days === null || Number.isInteger(days) && days >= 1 && days <= 3650)) {
    return json({error:'Kiểm tra mã yêu cầu và thời hạn.'}, 400);
  }
  const editDuration = body.action === 'duration';
  const device = await env.DB.prepare('SELECT fingerprint,model,approved,expires,license FROM projector_activations WHERE code=?').bind(code).first();
  if (!device) return json({error:'Không tìm thấy mã yêu cầu.'}, 404);
  const issued = seconds();
  if (editDuration && device.approved === null) return json({error:'Máy chưa được duyệt.'}, 409);
  if (!editDuration && device.approved !== null && (device.expires === null || device.expires > issued)) return json({error:'Máy đang có giấy phép còn hiệu lực.'}, 409);
  const expires = days === null ? null : issued + days * 86400;
  const payload = utf8.encode(JSON.stringify({v:1,model:device.model,device:device.fingerprint,iat:issued,exp:expires,jti:crypto.randomUUID()}));
  const key = await crypto.subtle.importKey('pkcs8', decode(env.ACTIVATION_SIGNING_KEY), {name:'ECDSA',namedCurve:'P-256'}, false, ['sign']);
  const signature = ecdsaDer(new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,payload)));
  const license = b64url(payload) + '.' + b64url(signature);
  const updated = editDuration
    ? await env.DB.prepare('UPDATE projector_activations SET expires=?,license=? WHERE code=? AND approved IS NOT NULL AND license IS ?')
      .bind(expires,license,code,device.license).run()
    : await env.DB.prepare('UPDATE projector_activations SET approved=?,expires=?,license=?,customer_name=COALESCE(?,customer_name) WHERE fingerprint=? AND (approved IS NULL OR expires<=?)')
      .bind(issued,expires,license,customerName || null,device.fingerprint,issued).run();
  if (updated.meta.changes !== 1) return json({error:'Yêu cầu đã được xử lý.'}, 409);
  return json({code,model:device.model,expires});
}
