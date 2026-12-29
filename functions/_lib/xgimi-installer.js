const profiles = new Map([
  ['xm03m','rs-10-pro'],
  ['dohko-1650','rs-20-pro-max'],
  ['dohko-1652','rs-20-ultra']
]);
const text = new TextEncoder();
const trialSeconds = 24 * 60 * 60;
const hex = value => Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2,'0')).join('');
const decode = value => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), character => character.charCodeAt(0));

function signatureBytes(encoded) {
  const der = decode(encoded);
  if (der[0] !== 48 || der[1] !== der.length - 2) throw new Error('Signature');
  const raw = new Uint8Array(64);
  let offset = 2;
  for (let half = 0; half < 2; half++) {
    if (der[offset++] !== 2) throw new Error('Signature');
    const size = der[offset++];
    if (!size || size > 33 || offset + size > der.length) throw new Error('Signature');
    let value = der.slice(offset,offset + size);
    if (value[0] & 128 || (value.length > 1 && value[0] === 0 && !(value[1] & 128))) throw new Error('Signature');
    if (value.length === 33) value = value.slice(1);
    raw.set(value,half * 32 + 32 - value.length);
    offset += size;
  }
  if (offset !== der.length) throw new Error('Signature');
  return raw;
}

const trialHistoryTable='CREATE TABLE IF NOT EXISTS xgimi_beta_trial_history (fingerprint TEXT PRIMARY KEY, first_seen INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)';

export async function deleteActivationWithTrialHistory(db,code) {
  await db.prepare(trialHistoryTable).run();
  const [ , deleted] = await db.batch([
    db.prepare('INSERT INTO xgimi_beta_trial_history(fingerprint,first_seen,revoked) SELECT fingerprint,created,1 FROM projector_activations WHERE code=? ON CONFLICT(fingerprint) DO UPDATE SET revoked=1').bind(code),
    db.prepare('DELETE FROM projector_activations WHERE code=?').bind(code)
  ]);
  return deleted;
}

async function tables(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS xgimi_beta_keys (profile TEXT PRIMARY KEY, access_key TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS xgimi_beta_challenges (nonce TEXT PRIMARY KEY, profile TEXT NOT NULL, until_at INTEGER NOT NULL)'),
    db.prepare(trialHistoryTable)
  ]);
}

export async function xgimiInstaller({request,env,route,json,ownerSession,rate}) {
  const owner = route.startsWith('admin/');
  const reply = (data,status=200) => json(data,status,{'Cache-Control':'no-store'});
  if (owner && !await ownerSession(request,env)) return reply({error:'Đăng nhập tài khoản chủ website.'},401);
  if (owner && request.headers.get('Origin') !== new URL(request.url).origin) return reply({error:'Nguồn yêu cầu không hợp lệ.'},403);
  if (request.method !== 'POST') return reply({error:'Chỉ hỗ trợ POST.'},405);
  if (!env.DB || !env.RATE_LIMIT_SALT) return reply({error:'Dịch vụ chưa được cấu hình.'},503);
  if (!await rate(env,request,owner ? 'xgimi-beta-admin' : 'xgimi-beta-download',owner ? 20 : 150)) return reply({error:'Vui lòng thử lại sau.'},429);
  const reader = request.body?.getReader();
  if (!reader) return reply({error:'Thiếu dữ liệu.'},400);
  const buffer = new Uint8Array(4096);
  let size = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    if (size + value.length > buffer.length) {
      await reader.cancel();
      return reply({error:'Yêu cầu quá lớn.'},413);
    }
    buffer.set(value,size);
    size += value.length;
  }
  let body;
  try { body = JSON.parse(new TextDecoder().decode(buffer.subarray(0,size))); } catch { return reply({error:'Dữ liệu không hợp lệ.'},400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({error:'Dữ liệu không hợp lệ.'},400);
  const db = env.DB;
  if (owner) {
    const keys = body.keys;
    if (!keys || Object.keys(keys).length !== profiles.size ||
        Array.from(profiles.keys()).some(profile => !/^[A-Za-z0-9_-]{32}$/.test(keys[profile] || ''))) {
      return reply({error:'Tệp cấp quyền phải có đủ ba mã bản thử.'},400);
    }
    await tables(db);
    await db.batch(Array.from(profiles.keys(), profile =>
      db.prepare('INSERT INTO xgimi_beta_keys(profile,access_key) VALUES(?,?) ON CONFLICT(profile) DO UPDATE SET access_key=excluded.access_key')
        .bind(profile,keys[profile])));
    return reply({ok:true});
  }
  const model = profiles.get(body.profile);
  if (!model) return reply({error:'Chưa hỗ trợ gói máy này.'},400);
  await tables(db);
  const now = Math.floor(Date.now()/1000);
  if (body.action === 'challenge') {
    const key = await db.prepare('SELECT 1 AS available FROM xgimi_beta_keys WHERE profile=?').bind(body.profile).first();
    if (!key) return reply({error:'Chủ website chưa mở tải gói thử này.'},503);
    const nonce = hex(crypto.getRandomValues(new Uint8Array(24)));
    await db.batch([db.prepare('DELETE FROM xgimi_beta_challenges WHERE until_at<?').bind(now),
      db.prepare('INSERT INTO xgimi_beta_challenges(nonce,profile,until_at) VALUES(?,?,?)').bind(nonce,body.profile,now + 90)]);
    return reply({nonce});
  }
  if (body.action !== 'redeem' || !/^[0-9a-f]{48}$/.test(body.nonce || '') ||
      !/^[A-Za-z0-9_-]{100,150}$/.test(body.publicKey || '') || !/^[A-Za-z0-9_-]{80,110}$/.test(body.proof || '')) {
    return reply({error:'Bằng chứng thiết bị không hợp lệ.'},400);
  }
  let fingerprint;
  try {
    const key = await crypto.subtle.importKey('spki',decode(body.publicKey),{name:'ECDSA',namedCurve:'P-256'},true,['verify']);
    if (!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signatureBytes(body.proof),text.encode('cleantv-installer-v1:'+body.nonce))) {
      return reply({error:'Chữ ký thiết bị không hợp lệ.'},403);
    }
    fingerprint = hex(await crypto.subtle.digest('SHA-256',await crypto.subtle.exportKey('spki',key)));
  } catch { return reply({error:'Không xác minh được thiết bị.'},403); }
  const consumed = await db.prepare('DELETE FROM xgimi_beta_challenges WHERE nonce=? AND profile=? AND until_at>=?')
    .bind(body.nonce,body.profile,now).run();
  if (consumed.meta.changes !== 1) return reply({error:'Yêu cầu đã dùng hoặc hết hạn. Chạy lại bộ cài.'},409);
  const key = await db.prepare('SELECT access_key FROM xgimi_beta_keys WHERE profile=?').bind(body.profile).first();
  if (!key) return reply({error:'Gói này hiện chưa mở tải.'},503);
  await db.batch([
    db.prepare('INSERT INTO projector_activations(fingerprint,code,model,created) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM xgimi_beta_trial_history WHERE fingerprint=?) ON CONFLICT(fingerprint) DO NOTHING')
      .bind(fingerprint,hex(crypto.getRandomValues(new Uint8Array(8))).toUpperCase(),model,now,fingerprint),
    db.prepare('INSERT INTO xgimi_beta_trial_history(fingerprint,first_seen) SELECT fingerprint,created FROM projector_activations WHERE fingerprint=? AND model=? ON CONFLICT(fingerprint) DO NOTHING')
      .bind(fingerprint,model)
  ]);
  const device = await db.prepare('SELECT a.code,a.model,a.approved,a.expires,a.locked,a.license,t.first_seen,t.revoked FROM projector_activations a JOIN xgimi_beta_trial_history t ON t.fingerprint=a.fingerprint WHERE a.fingerprint=?')
    .bind(fingerprint).first();
  if (!device || device.model !== model || device.locked) {
    return reply({error:'Thiết bị đã bị khóa, bị gỡ hoặc không khớp gói.'},403);
  }
  if (device.approved !== null && device.license && (device.expires === null || device.expires > now)) {
    return reply({accessKey:key.access_key,status:'approved',code:device.code});
  }
  const trialEnds = device.first_seen + trialSeconds;
  if (device.approved === null && !device.license && !device.revoked && now < trialEnds) {
    return reply({accessKey:key.access_key,status:'trial',trialEnds,code:device.code});
  }
  return reply({error:'Máy đã hết thời gian dùng thử hoặc giấy phép không còn hiệu lực. Duyệt hoặc gia hạn trong Active.'},403);
}
