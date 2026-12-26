import { activationRoute } from '../_lib/projector-activation.js';
import { xgimiInstaller } from '../_lib/xgimi-installer.js';
const badgeKeys=new Set(['new','member','fan','super','heart-fan','heart-master','supporter']);
function badgePreferences(value){try{const data=typeof value==='string'?JSON.parse(value):value;return Object.fromEntries(Object.entries(data||{}).filter(([key,v])=>badgeKeys.has(key)&&typeof v==='boolean'))}catch{return {}}}
const supporterSchemaReady=new WeakMap();
async function ensureSupporterAccounts(DB){let ready=supporterSchemaReady.get(DB);if(!ready){ready=DB.batch([DB.prepare('CREATE TABLE IF NOT EXISTS supporter_accounts (supporter_id TEXT PRIMARY KEY REFERENCES supporter_registry(id) ON DELETE CASCADE,email TEXT NOT NULL)'),DB.prepare('CREATE INDEX IF NOT EXISTS supporter_accounts_email ON supporter_accounts(email)'),DB.prepare("CREATE TABLE IF NOT EXISTS user_badge_preferences (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,preferences TEXT NOT NULL DEFAULT '{}')"),DB.prepare('CREATE TABLE IF NOT EXISTS user_display_names (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,display_name TEXT NOT NULL,changed_at INTEGER NOT NULL)'),DB.prepare('CREATE TABLE IF NOT EXISTS user_display_name_claims (name_key TEXT PRIMARY KEY,user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE)')]);supporterSchemaReady.set(DB,ready);ready.catch(()=>supporterSchemaReady.delete(DB))}await ready}
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const pageOK=p=>typeof p==='string'&&/^\/[a-z0-9\-/]{0,180}$/.test(p);
const savedSlugOK=s=>typeof s==='string'&&s.length<=120&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const clean=v=>typeof v==='string'?v.trim():'';
const profanityTokens=value=>value.normalize('NFC').toLocaleLowerCase('vi-VN').match(/[\p{L}\p{M}\p{N}]+/gu)||[];
const prohibitedExactWords=new Set(['địt','đụ','đéo','cặc','lồn','buồi','cứt','đĩ','đỹ','đỵt','buồy']);
const prohibitedExactTokens=new Set(['dm','đm','dmm','đmm','dcm','đcm','dcmm','dcmn','vcl','vl','cc','cl','svrr','dit','dyt','buoy','memay','ditmemay','ditme','caidit','ditnhau']);
const prohibitedPhrases=['đụ má','đụ mẹ','đụ bố','địt bố','địt cụ','đụ cụ','địt tổ','đụ tổ','địt cha','đụ cha','đụ cả họ','địt cả họ','địt mẹ','địt mẹ mày','đéo mẹ','mẹ mày','bố mày','vãi lồn','vãi cặc','dụ má','đụ mé','dụ mé','chó chết','con chó','thằng chó','đồ chó','con đĩ','đồ khốn','đồ mất dạy','súc vật rẻ rách','óc chó','đồ ngu','thằng ngu','mất dạy','vô học','súc vật','rác rưởi','câm mồm','du ma','du me','du bo','dit bo','dit cu','du cu','dit to','du to','dit cha','du cha','du ca ho','dit ca ho','dit me','dit me may','deo me','me may','bo may','vai lon','vai cac','cho chet','con cho','thang cho','do cho','con di','do khon','do mat day','suc vat re rach','oc cho','do ngu','thang ngu','mat day','vo hoc','suc vat','rac ruoi','cam mom'];
function escapeRegExp(value){return value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
const prohibitedPhrasePatterns=prohibitedPhrases.map(phrase=>new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${phrase.trim().split(/\s+/).map(escapeRegExp).join('\\s+')}(?=$|[^\\p{L}\\p{M}\\p{N}])`,'iu'));
function containsProhibitedLanguage(value){const tokens=profanityTokens(value);if(tokens.some(word=>prohibitedExactWords.has(word)||prohibitedExactTokens.has(word)))return true;return prohibitedPhrasePatterns.some(pattern=>pattern.test(value.normalize('NFC')))}
const displayNameKey=value=>String(value||'').normalize('NFKC').replace(/\p{Cf}/gu,'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('vi-VN');
const reservedDisplayName=name=>/admin|moderator|quantrivien|chuwebsite/.test(name.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]/g,''));
const nameClaimConflict=error=>/user_display_name_claims\.name_key/.test(String(error?.message)+' '+String(error?.cause?.message));
async function displayNameTaken(DB,name,exceptId=''){const key=displayNameKey(name),rows=await DB.prepare('SELECT id,name FROM users WHERE id<>?').bind(exceptId).all();if((rows.results||[]).some(row=>displayNameKey(row.name)===key))return true;return Boolean(await DB.prepare('SELECT user_id FROM user_display_name_claims WHERE name_key=? AND user_id<>?').bind(key,exceptId).first())}
async function googleAccount(env,profile){const existing=await env.DB.prepare('SELECT id,name FROM users WHERE google_sub=?').bind(profile.sub).first();if(existing){await env.DB.prepare("UPDATE users SET email=?,updated_at=datetime('now') WHERE id=?").bind(profile.email.toLowerCase(),existing.id).run();return existing}let base=[...profile.name.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().replace(/\s+/g,' ')].slice(0,40).join('');if([...base].length<2||containsProhibitedLanguage(base)||reservedDisplayName(base))base='Thành viên';const [names,claims]=await Promise.all([env.DB.prepare('SELECT name FROM users').all(),env.DB.prepare('SELECT name_key FROM user_display_name_claims').all()]),taken=new Set([...(names.results||[]).map(row=>displayNameKey(row.name)),...(claims.results||[]).map(row=>row.name_key)]);for(let number=1;number<=taken.size+2;number++){const suffix=number===1?'':' '+number,name=[...base].slice(0,40-suffix.length).join('').trimEnd()+suffix;if(taken.has(displayNameKey(name)))continue;const id=crypto.randomUUID();try{await env.DB.batch([env.DB.prepare("INSERT INTO users(id,google_sub,email,name,created_at,updated_at) VALUES(?,?,?,?,datetime('now'),datetime('now')) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,updated_at=datetime('now')").bind(id,profile.sub,profile.email.toLowerCase(),name),env.DB.prepare('INSERT INTO user_display_name_claims(name_key,user_id) SELECT ?,id FROM users WHERE id=?').bind(displayNameKey(name),id)]);return await env.DB.prepare('SELECT id,name FROM users WHERE google_sub=?').bind(profile.sub).first()}catch(error){if(!nameClaimConflict(error))throw error;taken.add(displayNameKey(name))}}throw Error('No available display name')}
const cookie=(request,name)=>{const s=request.headers.get('Cookie')||'';return s.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||''};
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async value=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
const randomToken=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const b64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function decodeB64url(value){try{const raw=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));return Uint8Array.from(raw,c=>c.charCodeAt(0))}catch{return new Uint8Array()}}
async function ownerCookie(env,scope='owner-session',expires=Math.floor(Date.now()/1000)+43200){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.ADMIN_TOKEN),{name:'HMAC',hash:'SHA-256'},false,['sign']),signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(scope+':'+expires));return `${expires}.${b64url(signature)}`}
async function verifyOwnerCookie(request,env,name,scope){if(!env.ADMIN_TOKEN)return false;const [expiry,signature,...rest]=cookie(request,name).split('.');if(rest.length||!/^\d{10}$/.test(expiry||'')||Number(expiry)<=Math.floor(Date.now()/1000)||!signature)return false;const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.ADMIN_TOKEN),{name:'HMAC',hash:'SHA-256'},false,['verify']);return crypto.subtle.verify('HMAC',key,decodeB64url(signature),new TextEncoder().encode(scope+':'+expiry))}
const ownerScopes=new Map([
 ['dashboard',{name:'mtk_owner_session',signature:'owner-session'}],
 ['active',{name:'mtk_owner_active',signature:'owner-active'}],
 ['kids',{name:'mtk_owner_kids',signature:'owner-kids'}]
]);
function ownerScopeFor(request){
 const path=new URL(request.url).pathname;
 if(path==='/api/admin/activation'||path==='/api/admin/activation/')return 'active';
 if(/^\/api\/admin\/kids-(?:config|devices)\/?$/.test(path))return 'kids';
 return 'dashboard';
}
export function ownerSession(request,env,scope=ownerScopeFor(request)){
 const settings=ownerScopes.get(scope);
 return settings ? verifyOwnerCookie(request,env,settings.name,settings.signature) : Promise.resolve(false);
}
export const ownerPageSession=(request,env)=>verifyOwnerCookie(request,env,'mtk_owner_page','owner-page');
async function readBody(request){const reader=request.body?.getReader();if(!reader)return '';const chunks=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>12000){await reader.cancel();return null}chunks.push(value)}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}return new TextDecoder().decode(bytes)}
async function rate(env,request,scope,max){const ip=request.headers.get('CF-Connecting-IP')||'local';const digest=await hash(`${env.RATE_LIMIT_SALT}:${ip}`);const now=Math.floor(Date.now()/1000),key=`${scope}:${digest}:${Math.floor(now/600)}`;await env.DB.prepare('DELETE FROM rate_limits WHERE expires < ?').bind(now).run();const row=await env.DB.prepare('INSERT INTO rate_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key,now+660).first();return row.count<=max}
async function turnstile(env,request,token,action='community'){if(!env.TURNSTILE_SECRET||!token||token.length>2048)return false;const data=new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token});const ip=request.headers.get('CF-Connecting-IP');if(ip)data.set('remoteip',ip);const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:data});const result=await response.json();return result.success===true&&result.hostname===new URL(request.url).hostname&&result.action===action}
async function currentUser(env,request){await ensureSupporterAccounts(env.DB);const token=cookie(request,'mtk_session');if(!token)return null;const row=await env.DB.prepare("SELECT u.id,u.email,u.name,u.role,u.chat_locked,(SELECT changed_at FROM user_display_names dn WHERE dn.user_id=u.id) AS name_changed_at,COALESCE((SELECT preferences FROM user_badge_preferences bp WHERE bp.user_id=u.id),'{}') AS badge_preferences,EXISTS(SELECT 1 FROM supporter_accounts sa JOIN supporter_registry sr ON sr.id=sa.supporter_id WHERE sa.email=lower(trim(u.email))) AS is_supporter,(SELECT COUNT(*) FROM comments c WHERE c.user_id=u.id AND c.status='approved') AS comment_count,(SELECT COUNT(*) FROM likes l WHERE l.user_id=u.id) AS like_count FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? ").bind(await hash(token),Math.floor(Date.now()/1000)).first();return row||null}
const kidsSchemaReady=new WeakMap();
async function ensureKids(DB){
 let ready=kidsSchemaReady.get(DB);
 if(!ready){
  ready=(async()=>{
   await DB.prepare("CREATE TABLE IF NOT EXISTS kids_settings(id INTEGER PRIMARY KEY CHECK(id=1),password_salt TEXT NOT NULL,password_hash TEXT NOT NULL,mode TEXT NOT NULL DEFAULT 'timed',minutes INTEGER NOT NULL DEFAULT 20,grade TEXT NOT NULL DEFAULT 'primary',pending_grade TEXT,force_lock INTEGER NOT NULL DEFAULT 0,question_count INTEGER NOT NULL DEFAULT 10,revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
   try{await DB.prepare('ALTER TABLE kids_settings ADD COLUMN question_count INTEGER NOT NULL DEFAULT 10').run()}catch{}
   const salt=randomToken();await DB.prepare("INSERT OR IGNORE INTO kids_settings(id,password_salt,password_hash,mode,minutes,grade,force_lock,question_count,revision) VALUES(1,?,?,'timed',20,'primary',0,10,1)").bind(salt,await hash(salt+':matkhau123')).run();
   await DB.prepare("CREATE TABLE IF NOT EXISTS kids_devices(device_id TEXT PRIMARY KEY,name TEXT NOT NULL,model TEXT NOT NULL DEFAULT '',first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
   await DB.prepare("CREATE TABLE IF NOT EXISTS kids_device_settings(device_id TEXT PRIMARY KEY REFERENCES kids_devices(device_id) ON DELETE CASCADE,password_salt TEXT NOT NULL,password_hash TEXT NOT NULL,mode TEXT NOT NULL DEFAULT 'timed',minutes INTEGER NOT NULL DEFAULT 20,grade TEXT NOT NULL DEFAULT 'primary',pending_grade TEXT,force_lock INTEGER NOT NULL DEFAULT 0,question_count INTEGER NOT NULL DEFAULT 10,revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  })();
  kidsSchemaReady.set(DB,ready);ready.catch(()=>kidsSchemaReady.delete(DB));
 }
 await ready;
}
const kidsPublicConfig=row=>({mode:row.mode,minutes:Number(row.minutes)||20,grade:row.grade,pendingGrade:row.pending_grade||'',forceLock:Boolean(row.force_lock),questionCount:Math.max(1,Math.min(50,Number(row.question_count)||10)),revision:Number(row.revision)||1,updatedAt:row.updated_at});const cookieHeader=(name,value,attrs='')=>`${name}=${value}; ${attrs}`;
const kidsDeviceIdOK=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id);
async function kidsDeviceConfig(DB,deviceId){if(kidsDeviceIdOK(deviceId)){const row=await DB.prepare('SELECT s.mode,s.minutes,s.grade,s.pending_grade,s.force_lock,s.question_count,s.revision,s.updated_at,d.name AS device_name FROM kids_device_settings s JOIN kids_devices d ON d.device_id=s.device_id WHERE s.device_id=?').bind(deviceId).first();if(row)return {...kidsPublicConfig(row),deviceId,deviceName:row.device_name}}const row=await DB.prepare('SELECT mode,minutes,grade,pending_grade,force_lock,question_count,revision,updated_at FROM kids_settings WHERE id=1').first();return kidsPublicConfig(row)}
async function oauthStart(request,env,url,body){if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)return json({error:'Đăng nhập đang chờ cấu hình Google OAuth trên Cloudflare.'},503);const returnTo=pageOK(body.returnTo)?body.returnTo:'/cong-dong/';const state=randomToken();await env.DB.prepare('INSERT INTO oauth_states(state,return_to,expires_at) VALUES(?,?,?)').bind(state,returnTo,Math.floor(Date.now()/1000)+600).run();const redirectUri=`${url.origin}/api/auth/google/callback`;const authorize=new URL('https://accounts.google.com/o/oauth2/v2/auth');authorize.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:redirectUri,response_type:'code',scope:'openid email profile',state,include_granted_scopes:'true',prompt:'select_account'});return json({url:authorize.href},200,{ 'Set-Cookie':cookieHeader('mtk_oauth_state',state,'HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600')})}
async function oauthCallback(request,env,url){await ensureSupporterAccounts(env.DB);const denied=()=>Response.redirect(new URL('/cong-dong/?dang-nhap=that-bai',url.origin),303);const state=new URL(request.url).searchParams.get('state')||'',code=new URL(request.url).searchParams.get('code')||'';if(!state||!code||cookie(request,'mtk_oauth_state')!==state)return denied();const record=await env.DB.prepare('SELECT return_to FROM oauth_states WHERE state=? AND expires_at>?').bind(state,Math.floor(Date.now()/1000)).first();await env.DB.prepare('DELETE FROM oauth_states WHERE state=?').bind(state).run();if(!record)return denied();const redirectUri=`${url.origin}/api/auth/google/callback`;const tokenResponse=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:redirectUri,grant_type:'authorization_code'})});if(!tokenResponse.ok)return denied();const token=await tokenResponse.json();if(!token.access_token)return denied();const profileResponse=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:`Bearer ${token.access_token}`}});if(!profileResponse.ok)return denied();const profile=await profileResponse.json();if(profile.email_verified!==true||typeof profile.sub!=='string'||typeof profile.email!=='string'||typeof profile.name!=='string')return denied();const user=await googleAccount(env,profile);const session=randomToken(),expires=Math.floor(Date.now()/1000)+2592000;await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,datetime(\'now\'))').bind(await hash(session),user.id,expires).run();const target=new URL(record.return_to,url.origin);target.searchParams.delete('dang-nhap');const headers=new Headers({Location:target.href});headers.append('Set-Cookie',cookieHeader('mtk_session',session,'HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000'));headers.append('Set-Cookie',cookieHeader('mtk_oauth_state','','HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0'));return new Response(null,{status:303,headers})}
async function changeDisplayName(db,user,displayName,{byOwner=false}={}){
   const rawName=clean(displayName).normalize('NFC'),name=rawName.replace(/\s+/g,' '),length=[...name].length;
   if(length<2||length>40||/[\p{Cc}\p{Cf}]/u.test(rawName))return json({error:'Tên hiển thị cần từ 2–40 ký tự, không chứa ký tự điều khiển hoặc ký tự ẩn.'},400);
   if(containsProhibitedLanguage(name))return json({error:'Tên hiển thị có từ ngữ không phù hợp. Vui lòng chọn tên khác.'},400);
   if(reservedDisplayName(name))return json({error:'Tên hiển thị không được giả danh quản trị viên hoặc chủ website.'},400);
   const isAdmin=user.role==='admin';
   const bypassCooldown=isAdmin||byOwner;
   const now=Math.floor(Date.now()/1000),cooldown=30*86400;
   const available=!isAdmin&&user.name_changed_at?Number(user.name_changed_at)+cooldown:0;
   if(name===user.name)return json({ok:true,name,changed:false,nameChangeAvailableAt:available?new Date(available*1000).toISOString():null});
   if(!bypassCooldown&&now<available)return json({error:'Bạn chỉ được đổi tên 30 ngày một lần. Có thể đổi tiếp từ '+new Date(available*1000).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+'.',nameChangeAvailableAt:new Date(available*1000).toISOString()},409);
   if(await displayNameTaken(db,name,user.id))return json({error:'Tên hiển thị đã có người sử dụng. Vui lòng chọn tên khác.'},409);
   let results;try{results=await db.batch([
    db.prepare('INSERT INTO user_display_names(user_id,display_name,changed_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,changed_at=excluded.changed_at WHERE ?=1 OR user_display_names.changed_at<=?').bind(user.id,name,now,Number(bypassCooldown),now-cooldown),
    db.prepare('INSERT INTO user_display_name_claims(name_key,user_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM user_display_names WHERE user_id=? AND display_name=? AND changed_at=?) ON CONFLICT(user_id) DO UPDATE SET name_key=excluded.name_key').bind(displayNameKey(name),user.id,user.id,name,now),
    db.prepare("UPDATE users SET name=?,updated_at=datetime('now') WHERE id=? AND EXISTS(SELECT 1 FROM user_display_names WHERE user_id=? AND display_name=? AND changed_at=?)").bind(name,user.id,user.id,name,now),
    db.prepare('UPDATE comments SET name=? WHERE user_id=? AND EXISTS(SELECT 1 FROM user_display_names WHERE user_id=? AND display_name=? AND changed_at=?)').bind(name,user.id,user.id,name,now)
   ]);}catch(error){if(nameClaimConflict(error))return json({error:'Tên hiển thị đã có người sử dụng. Vui lòng chọn tên khác.'},409);throw error}if(!results[0].meta?.changes)return json({error:'Tên vừa được thay đổi. Hãy tải lại trang để xem ngày có thể đổi tiếp.'},409);
   return json({ok:true,changed:true,name,nameChangeAvailableAt:isAdmin?null:new Date((now+cooldown)*1000).toISOString()});
}
async function handle(context){const {request,env}=context;const url=new URL(request.url),route=url.pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');if(route==='auth/google/callback'&&request.method==='GET'){if(!env.DB)return json({error:'Cộng đồng chưa được cấu hình.'},503);return oauthCallback(request,env,url)}
 if(request.method==='GET'&&route==='schedule'){
  const cache=globalThis.caches?.default,cacheKey=new Request(new URL('/api/schedule',url.origin));
  const cached=cache?await cache.match(cacheKey):null;
  try{
   const upstream=await fetch('https://api.bilibili.com/pgc/view/web/season?season_id=45969',{headers:{Accept:'application/json','User-Agent':'mucthanky.com schedule reader',Referer:'https://www.bilibili.com/'},cf:{cacheTtl:3600,cacheTtlByStatus:{'200-299':3600,'400-599':0}}});
   if(!upstream.ok)throw new Error(`Bilibili returned ${upstream.status}`);
   const data=await upstream.json(),source=data.result?.episodes;
   if(data.code!==0||!Array.isArray(source))throw new Error('Invalid Bilibili schedule');
   const now=Math.floor(Date.now()/1000);
   const episodes=source.filter(e=>e.section_type===0&&/^\d+$/.test(String(e.title))&&Number(e.pub_time)>0&&/^https:\/\/www\.bilibili\.com\/bangumi\/play\/ep\d+/.test(e.link||e.share_url||''))
    .map(e=>({number:Number(e.title),title:String(e.long_title||''),date:new Date(Number(e.pub_time)*1000+8*60*60*1000).toISOString().slice(0,10),url:e.link||e.share_url,status:Number(e.pub_time)<=now?'released':'scheduled',updated_at:new Date().toISOString()}));
   if(!episodes.length)throw new Error('No official episodes found');
   const response=json({episodes,source:'Lịch phát chính thức',syncedAt:new Date().toISOString()},200,{'Cache-Control':'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'});
   if(cache)context.waitUntil(cache.put(cacheKey,response.clone()));
   return response;
  }catch(error){if(cached)return cached;console.error('Schedule sync unavailable',error?.name);if(env.DB){const rows=await env.DB.prepare('SELECT number,title,date,url,status,updated_at FROM episode_schedule ORDER BY number DESC').all();if(rows.results?.length)return json({episodes:rows.results,source:'Bản đồng bộ dự phòng',syncedAt:rows.results[0]?.updated_at||null})}return json({error:'Lịch chính thức tạm thời chưa tải được.'},503)}
 }
  if(request.method==='GET'&&route==='youtube-playlist'){
   const cache=globalThis.caches?.default,cacheKey=new Request(new URL('/api/youtube-playlist',url.origin)),cached=cache?await cache.match(cacheKey):null;
   if(!env.YOUTUBE_API_KEY){const response=json({count:99,automatic:false,playlistId:'PLLHHjiXKHAhY',updatedAt:null},200,{'Cache-Control':'public, max-age=0, s-maxage=300'});return response}
   try{
    const endpoint=new URL('https://www.googleapis.com/youtube/v3/playlists');endpoint.search=new URLSearchParams({part:'contentDetails',id:'PLLHHjiXKHAhY',key:env.YOUTUBE_API_KEY});
    const upstream=await fetch(endpoint,{headers:{Accept:'application/json'},cf:{cacheTtl:3600,cacheTtlByStatus:{'200-299':3600,'400-599':0}}});if(!upstream.ok)throw new Error(`YouTube API returned ${upstream.status}`);
    const data=await upstream.json(),count=Number(data.items?.[0]?.contentDetails?.itemCount);if(!Number.isInteger(count)||count<0)throw new Error('Playlist count is unavailable');
    const response=json({count,automatic:true,playlistId:'PLLHHjiXKHAhY',updatedAt:new Date().toISOString()},200,{'Cache-Control':'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'});if(cache)context.waitUntil(cache.put(cacheKey,response.clone()));return response;
   }catch(error){if(cached)return cached;console.error('YouTube playlist sync unavailable',error?.name);return json({count:99,automatic:false,playlistId:'PLLHHjiXKHAhY',updatedAt:null},200,{'Cache-Control':'public, max-age=0, s-maxage=300'})}
  }
 if(request.method==='GET'&&route==='youtube-review'){
  const playlistId='PLEuW4HT3Byok',cache=globalThis.caches?.default,cacheKey=new Request(new URL('/api/youtube-review',url.origin)),cached=cache?await cache.match(cacheKey):null;
  if(!env.YOUTUBE_API_KEY)return json({videoId:null,automatic:false,playlistId},200,{'Cache-Control':'public, max-age=0, s-maxage=300'});
  try{
   let pageToken='',items=[],pages=0;
   do{const endpoint=new URL('https://www.googleapis.com/youtube/v3/playlistItems');endpoint.search=new URLSearchParams({part:'snippet,contentDetails',playlistId,maxResults:'50',key:env.YOUTUBE_API_KEY,...(pageToken?{pageToken}:{})});const upstream=await fetch(endpoint,{headers:{Accept:'application/json'},cf:{cacheTtl:300,cacheTtlByStatus:{'200-299':300,'400-599':0}}});if(!upstream.ok)throw new Error('YouTube review playlist request failed');const data=await upstream.json();items.push(...(data.items||[]));pageToken=data.nextPageToken||'';pages++}while(pageToken&&pages<5);
   const candidates=items.map(item=>({item,videoId:item.contentDetails?.videoId||item.snippet?.resourceId?.videoId})).filter(entry=>/^[A-Za-z0-9_-]{11}$/.test(entry.videoId||'')&&!/^(private|deleted) video$/i.test(entry.item.snippet?.title||''));const latest=candidates.sort((a,b)=>(Date.parse(b.item.snippet?.publishedAt||'')||0)-(Date.parse(a.item.snippet?.publishedAt||'')||0))[0];
   if(!latest)return json({videoId:null,automatic:true,playlistId,itemsFound:items.length,candidatesFound:candidates.length},200,{'Cache-Control':'public, max-age=0, s-maxage=120'});
   const video={videoId:latest.videoId,title:String(latest.item.snippet?.title||'Review tập mới nhất').slice(0,180),publishedAt:latest.item.snippet?.publishedAt||null,thumbnail:latest.item.snippet?.thumbnails?.high?.url||latest.item.snippet?.thumbnails?.medium?.url||null};const response=json({...video,automatic:true,playlistId,updatedAt:new Date().toISOString()},200,{'Cache-Control':'public, max-age=0, s-maxage=300, stale-while-revalidate=600'});if(cache)context.waitUntil(cache.put(cacheKey,response.clone()));return response;
  }catch(error){if(cached)return cached;console.error('YouTube review playlist sync unavailable',error?.name);return json({videoId:null,automatic:false,playlistId},503,{'Cache-Control':'public, max-age=0, s-maxage=300'})}
 }
 if(route==='activation/device'||route==='admin/activation')return activationRoute({request,env,route,json,ownerSession,rate,b64url});
 if(route==='activation/installer'||route==='admin/xgimi-beta')return xgimiInstaller({request,env,route,json,ownerSession,rate});
 if(route==='admin/private-links'&&request.method==='GET'){
  if(!await ownerSession(request,env))return json({error:'Đăng nhập tài khoản chủ website.'},401);
  const expires=Number(cookie(request,'mtk_owner_session').split('.')[0]);
  const pageCookie=await ownerCookie(env,'owner-page',expires);
  return json({links:[{name:'Kích hoạt máy chiếu',path:'/active/'},{name:'Quản lý Kids',path:'/kids/'},{name:'Quản lý tài nguyên XGIMI',path:'/tai-nguyen-xgimi/quan-ly/'}]},200,
   {'Set-Cookie':cookieHeader('mtk_owner_page',pageCookie,'HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+Math.max(0,expires-Math.floor(Date.now()/1000)))});
 }
 if(!env.DB)return json({error:'Cộng đồng chưa được cấu hình.'},503);
 await ensureSupporterAccounts(env.DB);if(request.method==='GET'&&route==='kids/device-config'){await ensureKids(env.DB);return json(await kidsDeviceConfig(env.DB,url.searchParams.get('deviceId')))}
 if(request.method==='POST'&&route==='kids/verify'){
  await ensureKids(env.DB);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Yêu cầu JSON.'},415);
  if(!await rate(env,request,'kids-password',12))return json({error:'Thử quá nhiều lần. Hãy đợi 10 phút.'},429);
  const raw=await readBody(request);if(raw===null)return json({error:'Nội dung quá dài.'},413);
  let verifyBody;try{verifyBody=JSON.parse(raw)}catch{return json({error:'Dữ liệu không hợp lệ.'},400)}
  if(typeof verifyBody?.password!=='string'||verifyBody.password.length<1||verifyBody.password.length>64)return json({valid:false});
  const row=kidsDeviceIdOK(verifyBody.deviceId)?await env.DB.prepare('SELECT password_salt,password_hash,revision FROM kids_device_settings WHERE device_id=?').bind(verifyBody.deviceId).first():await env.DB.prepare('SELECT password_salt,password_hash,revision FROM kids_settings WHERE id=1').first();
  if(!row)return json({valid:false});
  const valid=await hash(row.password_salt+':'+verifyBody.password)===row.password_hash;
  return json({valid,revision:Number(row.revision)||1});
 }
   if(request.method==='GET'&&route==='admin/owner-session')return json({authenticated:await ownerSession(request,env,url.searchParams.get('scope')??'dashboard')});if(request.method==='GET'&&route==='admin/kids-config'){if(!await ownerSession(request,env))return json({error:'Hãy đăng nhập tài khoản chủ website.'},401);await ensureKids(env.DB);const deviceId=url.searchParams.get('deviceId');if(deviceId&&!kidsDeviceIdOK(deviceId))return json({error:'Mã thiết bị không hợp lệ.'},400);return json(await kidsDeviceConfig(env.DB,deviceId))}
   if(request.method==='GET'&&route==='admin/kids-devices'){if(!await ownerSession(request,env))return json({error:'Hãy đăng nhập tài khoản chủ website.'},401);await ensureKids(env.DB);const q=clean(url.searchParams.get('q')).slice(0,80),limit=Math.max(1,Math.min(50,Number(url.searchParams.get('limit'))||5)),offset=Math.max(0,Math.min(100000,Number.parseInt(url.searchParams.get('offset')||'0',10)||0)),term='%'+q+'%',where=q?'WHERE lower(name) LIKE lower(?) OR lower(model) LIKE lower(?) OR lower(device_id) LIKE lower(?)':'';const count=await env.DB.prepare(`SELECT COUNT(*) AS total FROM kids_devices ${where}`).bind(...(q?[term,term,term]:[])).first(),rows=await env.DB.prepare(`SELECT device_id,name,model,first_seen,last_seen FROM kids_devices ${where} ORDER BY name COLLATE NOCASE,first_seen,device_id LIMIT ? OFFSET ?`).bind(...(q?[term,term,term]:[]),limit,offset).all();return json({devices:rows.results||[],total:Number(count?.total)||0,limit,offset})}
  if(request.method==='GET'&&route==='auth/me'){const user=await currentUser(env,request);return json({authenticated:Boolean(user),user:user?{id:user.id,name:user.name,email:user.email,role:user.role||'member',chatLocked:Boolean(user.chat_locked),commentCount:Number(user.comment_count)||0,likeCount:Number(user.like_count)||0,isSupporter:Boolean(user.is_supporter),badgeVisibility:badgePreferences(user.badge_preferences),nameChangeAvailableAt:user.role!=='admin'&&user.name_changed_at?new Date((Number(user.name_changed_at)+30*86400)*1000).toISOString():null}:null})}
  if(request.method==='GET'&&route==='saved-pages'){const user=await currentUser(env,request);if(!user)return json({error:'Hãy đăng nhập Google để xem hồ sơ đã lưu.'},401);const rows=await env.DB.prepare('SELECT slug,created_at FROM saved_pages WHERE user_id=? ORDER BY created_at DESC,slug ASC').bind(user.id).all();return json({saved:rows.results||[]})}
  if(request.method==='GET'&&route==='comments'){
   const viewer=await currentUser(env,request),requestedLimit=Number(url.searchParams.get('limit'));
   const limit=[10,20,50].includes(requestedLimit)?requestedLimit:10,offset=Math.max(0,Math.min(100000,Number.parseInt(url.searchParams.get('offset')||'0',10)||0));
   const sort=url.searchParams.get('sort')==='oldest'?'oldest':'newest',direction=sort==='oldest'?'ASC':'DESC';
   const category=url.searchParams.get('category')||'all';
   const categorySql={all:'1=1',film:"c.page='/phim/'",novel:"(c.page='/truyen/' OR c.page LIKE '/truyen/%')",encyclopedia:"(c.page='/bach-khoa/' OR c.page LIKE '/bach-khoa/%' OR c.page='/nhan-vat/')",community:"c.page='/cong-dong/'",characters:"c.page='/nhan-vat/'",cultivation:"c.page='/canh-gioi/'"}[category]||'1=1';
   const totalRow=await env.DB.prepare(`SELECT COUNT(*) AS total FROM comments c WHERE c.parent_id IS NULL AND c.status IN ('approved','pending') AND ${categorySql}`).first(),total=Number(totalRow?.total)||0;
   const rootRows=await env.DB.prepare(`SELECT c.id FROM comments c WHERE c.parent_id IS NULL AND c.status IN ('approved','pending') AND ${categorySql} ORDER BY julianday(c.created_at) ${direction},c.id ${direction} LIMIT ? OFFSET ?`).bind(limit,offset).all();
   const rootIds=(rootRows.results||[]).map(row=>row.id);
   if(!rootIds.length)return json({comments:[],total,limit,offset,sort,category,scope:'global'});
   const placeholders=rootIds.map(()=>'?').join(','),rows=await env.DB.prepare(`WITH RECURSIVE thread(id,depth) AS (SELECT id,0 FROM comments WHERE id IN (${placeholders}) UNION ALL SELECT c.id,t.depth+1 FROM comments c JOIN thread t ON c.parent_id=t.id WHERE c.status IN ('approved','pending') AND t.depth<20) SELECT c.id,c.user_id,c.page,c.parent_id,c.name,c.body,c.created_at,COALESCE(u.role,'member') AS role,COALESCE(u.chat_locked,0) AS chat_locked,COALESCE(r.comment_count,0) AS comment_count,COALESCE((SELECT preferences FROM user_badge_preferences bp WHERE bp.user_id=c.user_id),'{}') AS badge_preferences,EXISTS(SELECT 1 FROM supporter_accounts sa JOIN supporter_registry sr ON sr.id=sa.supporter_id WHERE sa.email=lower(trim(u.email))) AS is_supporter,(SELECT COUNT(*) FROM likes al WHERE al.user_id=c.user_id) AS author_like_count,(SELECT COUNT(*) FROM likes l WHERE l.target_type='comment' AND l.target_id=c.id) AS like_count,EXISTS(SELECT 1 FROM likes l WHERE l.target_type='comment' AND l.target_id=c.id AND l.user_id=?) AS liked FROM comments c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN (SELECT user_id,COUNT(*) AS comment_count FROM comments WHERE status='approved' AND user_id IS NOT NULL GROUP BY user_id) r ON r.user_id=c.user_id WHERE c.id IN (SELECT id FROM thread) ORDER BY julianday(c.created_at) DESC,c.id DESC LIMIT 5000`).bind(...rootIds,viewer?.id||'').all();
   return json({comments:rows.results.map(({badge_preferences,...row})=>({...row,badge_visibility:badgePreferences(badge_preferences)})),canSeeHiddenBadges:viewer?.role==='admin',total,limit,offset,sort,category,threadsTruncated:(rows.results||[]).length>=5000,scope:'global'});
  }
 if(request.method==='GET'&&route==='likes'){const targetType=url.searchParams.get('type')||'',targetId=url.searchParams.get('id')||'';if(!['post','comment'].includes(targetType)||targetId.length>200||(targetType==='post'&&!pageOK(targetId)))return json({error:'Mục cần thả tim không hợp lệ.'},400);const viewer=await currentUser(env,request);const row=await env.DB.prepare('SELECT COUNT(*) AS count,EXISTS(SELECT 1 FROM likes WHERE target_type=? AND target_id=? AND user_id=?) AS liked FROM likes WHERE target_type=? AND target_id=?').bind(targetType,targetId,viewer?.id||'',targetType,targetId).first();return json({count:Number(row?.count)||0,liked:Boolean(row?.liked)})}
 if(request.method==='GET'&&route==='page-views'){const page=url.searchParams.get('page')||'';if(!pageOK(page))return json({error:'Trang cần đếm lượt xem không hợp lệ.'},400);const row=await env.DB.prepare('SELECT views FROM page_views WHERE page=?').bind(page).first();return json({page,views:Number(row?.views)||0})}
 if(request.method==='GET'&&route==='episodes'){const rows=await env.DB.prepare('SELECT id,title,description,thumbnail,published_at,url,source,kind FROM episodes ORDER BY published_at DESC LIMIT 100').all();return json({episodes:rows.results})}
 if(request.method==='GET'&&route==='supporters'){
  const requested=Number(url.searchParams.get('limit')),limit=[10,50,100].includes(requested)?requested:10,offset=Math.max(0,Math.min(100000,Number.parseInt(url.searchParams.get('offset')||'0',10)||0)),query=clean(url.searchParams.get('query')).slice(0,100).toLocaleLowerCase('vi-VN'),term=`%${query}%`,requestedSort=url.searchParams.get('sort'),sort=['newest','oldest','name_asc','name_desc'].includes(requestedSort)?requestedSort:'newest';
  const totalRow=await env.DB.prepare("SELECT COUNT(*) AS total FROM supporter_registry WHERE (?='' OR lower(display_name) LIKE lower(?))").bind(query,term).first();
  const overallRow=query?await env.DB.prepare('SELECT COUNT(*) AS total FROM supporter_registry').first():totalRow;
  let supporters;
  if(sort==='name_asc'||sort==='name_desc'){
   // Apply Vietnamese collation before pagination; SQLite NOCASE only folds ASCII.
   const rows=await env.DB.prepare("SELECT id,display_name,created_at FROM supporter_registry WHERE (?='' OR lower(display_name) LIKE lower(?))").bind(query,term).all();
   const collator=new Intl.Collator('vi-VN',{sensitivity:'base',numeric:true}),direction=sort==='name_desc'?-1:1;
   supporters=(rows.results||[]).sort((a,b)=>direction*collator.compare(a.display_name,b.display_name)||String(a.created_at).localeCompare(String(b.created_at))||String(a.id).localeCompare(String(b.id))).slice(offset,offset+limit);
  }else{
   const direction=sort==='oldest'?'ASC':'DESC';
   const rows=await env.DB.prepare(`SELECT id,display_name,created_at FROM supporter_registry WHERE (?='' OR lower(display_name) LIKE lower(?)) ORDER BY created_at ${direction},id ${direction} LIMIT ? OFFSET ?`).bind(query,term,limit,offset).all();
   supporters=rows.results||[];
  }
  return json({supporters,total:Number(totalRow?.total)||0,overallTotal:Number(overallRow?.total)||0,limit,offset,sort},200,{'Cache-Control':'no-store'});
 }
  if(!['POST','PATCH'].includes(request.method))return json({error:'Không tìm thấy.'},404);if(route!=='kids/device-config'&&request.headers.get('Origin')!==url.origin)return json({error:'Nguồn yêu cầu không hợp lệ.'},403);
 if(route==='auth/logout'&&request.method==='POST'){const session=cookie(request,'mtk_session');if(session)await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hash(session)).run();return json({ok:true},200,{'Set-Cookie':cookieHeader('mtk_session','','HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0')})}
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Yêu cầu JSON.'},415);const raw=await readBody(request);if(raw===null)return json({error:'Nội dung quá dài.'},413);let body;try{body=JSON.parse(raw)}catch{return json({error:'JSON không hợp lệ.'},400)}if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Dữ liệu không hợp lệ.'},400);
    if(route==='kids/device-config'&&request.method==='POST'){
     await ensureKids(env.DB);const deviceId=body.deviceId,model=clean(body.model).slice(0,80);if(!kidsDeviceIdOK(deviceId))return json({error:'Mã thiết bị không hợp lệ.'},400);
     const old=await env.DB.prepare('SELECT device_id FROM kids_devices WHERE device_id=?').bind(deviceId).first();let name='';if(!old){if(!await rate(env,request,'kids-device-register',12))return json({error:'Đã đạt giới hạn đăng ký thiết bị. Hãy thử lại sau.'},429);const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM kids_devices').first();let index=Number(count?.total||0)+1;while(await env.DB.prepare('SELECT device_id FROM kids_devices WHERE lower(name)=lower(?)').bind('Chromecast '+index).first())index++;name='Chromecast '+index}
    await env.DB.prepare("INSERT INTO kids_devices(device_id,name,model,first_seen,last_seen) VALUES(?,?,?,datetime('now'),datetime('now')) ON CONFLICT(device_id) DO UPDATE SET model=excluded.model,last_seen=datetime('now')").bind(deviceId,name||'Chromecast',model).run();
    await env.DB.prepare('INSERT OR IGNORE INTO kids_device_settings(device_id,password_salt,password_hash,mode,minutes,grade,pending_grade,force_lock,question_count,revision,updated_at) SELECT ?,password_salt,password_hash,mode,minutes,grade,pending_grade,force_lock,question_count,revision,updated_at FROM kids_settings WHERE id=1').bind(deviceId).run();
    return json(await kidsDeviceConfig(env.DB,deviceId));
   }
   if(route==='admin/kids-devices'&&request.method==='POST'){
    if(!await ownerSession(request,env))return json({error:'Hãy đăng nhập tài khoản chủ website.'},401);await ensureKids(env.DB);const deviceId=body.deviceId,name=clean(body.name).replace(/\s+/g,' ');if(!kidsDeviceIdOK(deviceId)||name.length<2||[...name].length>40||/[\p{Cc}\p{Cf}]/u.test(name))return json({error:'Tên máy cần từ 2 đến 40 ký tự.'},400);const duplicate=await env.DB.prepare('SELECT device_id FROM kids_devices WHERE lower(name)=lower(?) AND device_id<>?').bind(name,deviceId).first();if(duplicate)return json({error:'Tên này đang được dùng cho máy khác.'},409);const result=await env.DB.prepare('UPDATE kids_devices SET name=? WHERE device_id=?').bind(name,deviceId).run();if(!result.meta?.changes)return json({error:'Không tìm thấy máy này.'},404);return json({ok:true,deviceId,name});
   }
   if(route==='admin/kids-config'&&request.method==='POST'){
   if(!await ownerSession(request,env))return json({error:'Hãy đăng nhập tài khoản chủ website.'},401);
   await ensureKids(env.DB);
    const deviceId=body.deviceId||'',mode=body.mode,requestedGrade=body.grade,minutes=Number(body.minutes),questionCount=Number(body.questionCount??10),forceLock=body.forceLock===true,password=body.password,applyGrade=body.applyGrade==='next'?'next':'now';
    if(deviceId&&!kidsDeviceIdOK(deviceId))return json({error:'Mã thiết bị không hợp lệ.'},400);
    if(!['timed','strict','off'].includes(mode)||!['primary','middle'].includes(requestedGrade)||!Number.isInteger(minutes)||minutes<1||minutes>240||!Number.isInteger(questionCount)||questionCount<1||questionCount>50)return json({error:'Thiết lập thời gian hoặc khối học không hợp lệ.'},400);
    if(password!==undefined&&(typeof password!=='string'||password.length<6||password.length>64))return json({error:'Mật khẩu cần từ 6 đến 64 ký tự.'},400);
    const table=deviceId?'kids_device_settings':'kids_settings',old=deviceId?await env.DB.prepare('SELECT revision,grade FROM kids_device_settings WHERE device_id=?').bind(deviceId).first():await env.DB.prepare('SELECT revision,grade FROM kids_settings WHERE id=1').first();if(deviceId&&!old)return json({error:'Thiết bị chưa đăng ký. Mở app trên TV và thử lại.'},404);const revision=(Number(old?.revision)||1)+1;
    const defer=applyGrade==='next'&&old?.grade!==requestedGrade,grade=defer?old.grade:requestedGrade,pending=defer?requestedGrade:null;
    const where=deviceId?'device_id=?':'id=1',args=deviceId?[deviceId]:[];
    if(password!==undefined&&password.length){const salt=randomToken();await env.DB.prepare(`UPDATE ${table} SET password_salt=?,password_hash=?,mode=?,minutes=?,grade=?,pending_grade=?,force_lock=?,question_count=?,revision=?,updated_at=datetime('now') WHERE ${where}`).bind(salt,await hash(salt+':'+password),mode,minutes,grade,pending,forceLock||mode==='strict'?1:0,questionCount,revision,...args).run();}
    else await env.DB.prepare(`UPDATE ${table} SET mode=?,minutes=?,grade=?,pending_grade=?,force_lock=?,question_count=?,revision=?,updated_at=datetime('now') WHERE ${where}`).bind(mode,minutes,grade,pending,forceLock||mode==='strict'?1:0,questionCount,revision,...args).run();
    return json({ok:true,config:await kidsDeviceConfig(env.DB,deviceId)});
  }  if(route==='account/display-name'&&request.method==='POST'){
   const user=await currentUser(env,request);if(!user)return json({error:'Hãy đăng nhập để đổi tên hiển thị.'},401);
   return changeDisplayName(env.DB,user,body.displayName);
  }
  if(route==='badge-preferences'&&request.method==='POST'){const user=await currentUser(env,request);if(!user)return json({error:'Hãy đăng nhập để đổi hiển thị huy hiệu.'},401);const incoming=body.visibility;if(!incoming||typeof incoming!=='object'||Array.isArray(incoming)||Object.entries(incoming).some(([key,value])=>!badgeKeys.has(key)||typeof value!=='boolean'))return json({error:'Tùy chọn huy hiệu không hợp lệ.'},400);const preferences={...badgePreferences(user.badge_preferences),...incoming};await env.DB.prepare('INSERT INTO user_badge_preferences(user_id,preferences) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET preferences=excluded.preferences').bind(user.id,JSON.stringify(preferences)).run();return json({ok:true,badgeVisibility:preferences})}
  if(route==='saved-pages'&&request.method==='POST'){const user=await currentUser(env,request);if(!user)return json({error:'Hãy đăng nhập Google để đồng bộ hồ sơ đã lưu.'},401);const action=body.action;if(action==='import'){if(!Array.isArray(body.slugs)||body.slugs.length>80||body.slugs.some(slug=>!savedSlugOK(slug)))return json({error:'Danh sách hồ sơ cũ không hợp lệ.'},400);const slugs=[...new Set(body.slugs)];if(slugs.length)await env.DB.batch(slugs.map(slug=>env.DB.prepare('INSERT OR IGNORE INTO saved_pages(user_id,slug) VALUES(?,?)').bind(user.id,slug)));return json({ok:true,synced:slugs.length})}const slug=body.slug;if(!savedSlugOK(slug)||!['add','remove'].includes(action))return json({error:'Hồ sơ cần lưu không hợp lệ.'},400);if(action==='add')await env.DB.prepare('INSERT OR IGNORE INTO saved_pages(user_id,slug) VALUES(?,?)').bind(user.id,slug).run();else await env.DB.prepare('DELETE FROM saved_pages WHERE user_id=? AND slug=?').bind(user.id,slug).run();return json({ok:true,saved:action==='add'})}
 if(route==='auth/google'&&request.method==='POST'){if(pageOK(body.returnTo)&&body.returnTo==='/quan-tri/'){if(!env.RATE_LIMIT_SALT)return json({error:'Chưa cấu hình bảo vệ đăng nhập quản trị.'},503);if(!await rate(env,request,'admin-login',8))return json({error:'Bạn thử đăng nhập quá nhiều lần. Vui lòng chờ 10 phút rồi thử lại.'},429);if(!await turnstile(env,request,clean(body.turnstileToken),'admin_login'))return json({error:'Vui lòng hoàn tất xác minh chống spam trước khi đăng nhập quản trị.'},403)}else if(pageOK(body.returnTo)&&body.returnTo==='/tai-khoan/'){if(!env.RATE_LIMIT_SALT)return json({error:'Chưa cấu hình bảo vệ đăng nhập tài khoản.'},503);if(!await rate(env,request,'account-login',10))return json({error:'Bạn thử đăng nhập quá nhiều lần. Vui lòng chờ 10 phút rồi thử lại.'},429);if(!await turnstile(env,request,clean(body.turnstileToken),'account_login'))return json({error:'Vui lòng hoàn tất xác minh chống spam trước khi đăng nhập.'},403)}return oauthStart(request,env,url,body)}
 if(route==='page-views'&&request.method==='POST'){const page=clean(body.page);if(!pageOK(page))return json({error:'Trang cần đếm lượt xem không hợp lệ.'},400);if(!env.RATE_LIMIT_SALT||!await rate(env,request,'page-views',120)){const row=await env.DB.prepare('SELECT views FROM page_views WHERE page=?').bind(page).first();return json({page,views:Number(row?.views)||0,counted:false})}const row=await env.DB.prepare("INSERT INTO page_views(page,views,updated_at) VALUES(?,1,datetime('now')) ON CONFLICT(page) DO UPDATE SET views=page_views.views+1,updated_at=datetime('now') RETURNING views").bind(page).first();return json({page,views:Number(row?.views)||0,counted:true})}
 if(route==='admin/auth-token'&&request.method==='POST'){const settings=ownerScopes.get(body.scope??'dashboard');if(!settings)return json({error:'Khu vực đăng nhập không hợp lệ.'},400);if(!env.RATE_LIMIT_SALT)return json({error:'Chưa cấu hình bảo vệ đăng nhập quản trị.'},503);if(!await rate(env,request,'admin-login',8))return json({error:'Bạn thử đăng nhập quá nhiều lần. Vui lòng chờ 10 phút rồi thử lại.'},429);if(!await turnstile(env,request,clean(body.turnstileToken),'admin_login'))return json({error:'Vui lòng hoàn tất xác minh chống spam trước khi đăng nhập quản trị.'},403);if(!env.ADMIN_TOKEN||!env.ADMIN_USERNAME||!env.ADMIN_PASSWORD)return json({error:'Chủ website cần cấu hình ADMIN_USERNAME và ADMIN_PASSWORD trong Cloudflare.'},503);if(clean(body.username)!==env.ADMIN_USERNAME||typeof body.password!=='string'||body.password!==env.ADMIN_PASSWORD)return json({error:'Tài khoản hoặc mật khẩu không chính xác.'},401);const session=await ownerCookie(env,settings.signature);return json({ok:true},200,{'Set-Cookie':cookieHeader(settings.name,session,'HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=43200')})}
 if(route==='admin/logout'&&request.method==='POST'){
  const scope=body.scope??'dashboard',settings=ownerScopes.get(scope);
  if(!settings)return json({error:'Khu vực đăng xuất không hợp lệ.'},400);
  const response=json({ok:true},200,{'Set-Cookie':cookieHeader(settings.name,'','HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=0')});
  if(scope==='dashboard')response.headers.append('Set-Cookie',cookieHeader('mtk_owner_page','','HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'));
  return response;
 }
 if(route==='likes'&&request.method==='POST'){const user=await currentUser(env,request);if(!user)return json({error:'Đăng nhập Google để thả tim.'},401);const targetType=body.targetType,targetId=clean(body.targetId),liked=body.liked===true;if(!['post','comment'].includes(targetType)||targetId.length>200||(targetType==='post'&&!pageOK(targetId)))return json({error:'Mục cần thả tim không hợp lệ.'},400);if(targetType==='comment'){const target=await env.DB.prepare("SELECT id FROM comments WHERE id=? AND status='approved'").bind(targetId).first();if(!target)return json({error:'Bình luận không còn tồn tại.'},404)}if(liked)await env.DB.prepare('INSERT INTO likes(target_type,target_id,user_id) VALUES(?,?,?) ON CONFLICT(target_type,target_id,user_id) DO NOTHING').bind(targetType,targetId,user.id).run();else await env.DB.prepare('DELETE FROM likes WHERE target_type=? AND target_id=? AND user_id=?').bind(targetType,targetId,user.id).run();const row=await env.DB.prepare('SELECT COUNT(*) AS count,EXISTS(SELECT 1 FROM likes WHERE target_type=? AND target_id=? AND user_id=?) AS liked FROM likes WHERE target_type=? AND target_id=?').bind(targetType,targetId,user.id,targetType,targetId).first();return json({count:Number(row?.count)||0,liked:Boolean(row?.liked)})}
 
  if(route.startsWith('admin/')){
   const adminUser=await currentUser(env,request);
   const ownerAuthorized=await ownerSession(request,env);
   if(!ownerAuthorized&&adminUser?.role!=='admin')return json({error:'Không được phép. Hãy đăng nhập bằng tài khoản quản trị hoặc chủ website.'},401);
   if(route==='admin/supporters'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Chỉ chủ website mới được quản lý danh sách ghi danh.'},403);
    const action=clean(body.action)||'list';const email=clean(body.email).toLowerCase();if(email&&(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)))return json({error:'Email ghi danh chưa hợp lệ.'},400);
    if(action==='list'){
     const requested=Number(body.limit),limit=[10,50,100].includes(requested)?requested:10,offset=Math.max(0,Math.min(100000,Number.parseInt(body.offset,10)||0)),query=clean(body.query).slice(0,100).toLocaleLowerCase('vi-VN'),term=`%${query}%`,sort=body.sort==='oldest'?'ASC':'DESC';
     const totalRow=await env.DB.prepare("SELECT COUNT(*) AS total FROM supporter_registry WHERE (?='' OR lower(display_name) LIKE lower(?) OR id IN (SELECT supporter_id FROM supporter_accounts WHERE email LIKE lower(?)))").bind(query,term,term).first();
     const rows=await env.DB.prepare(`SELECT id,display_name,category,created_at,COALESCE((SELECT email FROM supporter_accounts sa WHERE sa.supporter_id=supporter_registry.id),'') AS email FROM supporter_registry WHERE (?='' OR lower(display_name) LIKE lower(?) OR id IN (SELECT supporter_id FROM supporter_accounts WHERE email LIKE lower(?))) ORDER BY created_at ${sort},id ${sort} LIMIT ? OFFSET ?`).bind(query,term,term,limit,offset).all();
     return json({supporters:rows.results||[],total:Number(totalRow?.total)||0,limit,offset,sort:sort==='ASC'?'oldest':'newest'});
    }
    if(action==='add'){
     const name=clean(body.displayName).replace(/\s+/g,' ').slice(0,80);
     if(name.length<2)return json({error:'Tên ghi danh cần có ít nhất 2 ký tự.'},400);
     const id=crypto.randomUUID();await env.DB.batch([env.DB.prepare('INSERT INTO supporter_registry(id,display_name) VALUES(?,?)').bind(id,name),...(email?[env.DB.prepare('INSERT INTO supporter_accounts(supporter_id,email) VALUES(?,?)').bind(id,email)]:[])]);
     return json({ok:true},201);
    }
    if(action==='update'){
     const id=clean(body.id),name=clean(body.displayName).replace(/\s+/g,' ').slice(0,80);
     if(!id||name.length<2)return json({error:'Thông tin ghi danh chưa hợp lệ.'},400);
     const existing=await env.DB.prepare('SELECT id FROM supporter_registry WHERE id=?').bind(id).first();if(!existing)return json({error:'Không tìm thấy mục ghi danh.'},404);await env.DB.batch([env.DB.prepare('UPDATE supporter_registry SET display_name=? WHERE id=?').bind(name,id),email?env.DB.prepare('INSERT INTO supporter_accounts(supporter_id,email) VALUES(?,?) ON CONFLICT(supporter_id) DO UPDATE SET email=excluded.email').bind(id,email):env.DB.prepare('DELETE FROM supporter_accounts WHERE supporter_id=?').bind(id)]);
     return json({ok:true});
    }
    if(action==='delete'){
     const id=clean(body.id);if(!id)return json({error:'Không xác định được mục ghi danh.'},400);
     const results=await env.DB.batch([env.DB.prepare('DELETE FROM supporter_accounts WHERE supporter_id=?').bind(id),env.DB.prepare('DELETE FROM supporter_registry WHERE id=?').bind(id)]),result=results[1];
     if(!result.meta?.changes)return json({error:'Mục ghi danh không còn tồn tại.'},404);
     return json({ok:true});
    }
    return json({error:'Thao tác ghi danh không hợp lệ.'},400);
   }
   if(route==='admin/comments'&&request.method==='POST'){
    const direction=body.sort==='oldest'?'ASC':'DESC';
    const requested=Number(body.limit),limit=[10,20,50].includes(requested)?requested:10,offset=Math.max(0,Math.min(100000,Number.parseInt(body.offset,10)||0)),query=clean(body.query).slice(0,100).toLowerCase(),category=clean(body.category)||'all';
    const categorySql={all:'1=1',film:"c.page='/phim/'",novel:"(c.page='/truyen/' OR c.page LIKE '/truyen/%')",encyclopedia:"(c.page='/bach-khoa/' OR c.page LIKE '/bach-khoa/%')",community:"c.page='/cong-dong/'"}[category]||'1=1',term=`%${query}%`;
    const where=`c.status IN ('approved','pending') AND ${categorySql} AND (?='' OR lower(c.name) LIKE ? OR lower(COALESCE(u.email,'')) LIKE ? OR lower(c.body) LIKE ?)`;
    const totalRow=await env.DB.prepare(`SELECT COUNT(*) AS total FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE ${where}`).bind(query,term,term,term).first();
    const rows=await env.DB.prepare(`SELECT c.id,c.user_id,c.page,c.parent_id,p.name AS parent_name,c.name,c.body,c.status,c.created_at,u.email,COALESCE(u.chat_locked,0) AS chat_locked,COALESCE(u.role,'member') AS role,(SELECT COUNT(*) FROM comments ac WHERE ac.user_id=c.user_id AND ac.status='approved') AS comment_count,(SELECT COUNT(*) FROM likes al WHERE al.user_id=c.user_id) AS author_like_count,EXISTS(SELECT 1 FROM supporter_accounts sa JOIN supporter_registry sr ON sr.id=sa.supporter_id WHERE sa.email=lower(trim(u.email))) AS is_supporter,COALESCE((SELECT preferences FROM user_badge_preferences bp WHERE bp.user_id=c.user_id),'{}') AS badge_preferences FROM comments c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN comments p ON p.id=c.parent_id WHERE ${where} ORDER BY julianday(c.created_at) ${direction},c.id ${direction} LIMIT ? OFFSET ?`).bind(query,term,term,term,limit,offset).all();
    return json({comments:rows.results,total:Number(totalRow?.total)||0,limit,offset,query,category});
   }
   if(route==='admin/analytics'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Thống kê truy cập chỉ dành cho chủ website.'},403);
    const where="page NOT IN ('/quan-tri/','/nguyen-minh-duy/','/404/') AND page NOT LIKE '/api/%'";
    const groups=await env.DB.prepare("SELECT CASE WHEN page='/' THEN 'home' WHEN page='/phim/' OR page LIKE '/phim/%' THEN 'film' WHEN page='/truyen/' OR page LIKE '/truyen/%' THEN 'novel' WHEN page='/bach-khoa/' OR page LIKE '/bach-khoa/%' OR page='/nhan-vat/' OR page LIKE '/nhan-vat/%' OR page='/canh-gioi/' OR page LIKE '/canh-gioi/%' THEN 'encyclopedia' WHEN page='/cong-dong/' OR page LIKE '/cong-dong/%' THEN 'community' ELSE 'other' END AS category,SUM(views) AS views,COUNT(*) AS pages FROM page_views WHERE "+where+" GROUP BY category").all();
    const top=await env.DB.prepare('SELECT page,views,updated_at FROM page_views WHERE '+where+' ORDER BY views DESC,page ASC LIMIT 20').all();
    return json({total:groups.results.reduce((n,r)=>n+Number(r.views),0),groups:groups.results,topPages:top.results,generatedAt:new Date().toISOString()});
   }
   if(route==='admin/user-display-name'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Chỉ chủ website mới được đổi tên tài khoản khác.'},403);
    const userId=clean(body.userId);
    if(!userId)return json({error:'Hãy chọn tài khoản cần đổi tên.'},400);
    const target=await env.DB.prepare('SELECT u.id,u.name,u.role,dn.changed_at AS name_changed_at FROM users u LEFT JOIN user_display_names dn ON dn.user_id=u.id WHERE u.id=?').bind(userId).first();
    if(!target)return json({error:'Không tìm thấy tài khoản.'},404);
    return changeDisplayName(env.DB,target,body.displayName,{byOwner:true});
   }
   if(route==='admin/users'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Chỉ chủ website mới được quản lý quyền tài khoản.'},403);
    const requested=Number(body.limit),limit=[10,20,50].includes(requested)?requested:10,offset=Math.max(0,Math.min(100000,Number.parseInt(body.offset,10)||0)),query=clean(body.query).slice(0,100).toLowerCase(),term='%'+query+'%',role=['admin','member','locked'].includes(body.role)?body.role:'all',direction=body.sort==='oldest'?'ASC':'DESC',roleSql=role==='locked'?'u.chat_locked=1':role==='all'?'1=1':'u.role=?',args=[query,term,term,...(['admin','member'].includes(role)?[role]:[])],where="(?='' OR lower(u.name) LIKE ? OR lower(u.email) LIKE ?) AND "+roleSql;
    const totalRow=await env.DB.prepare('SELECT COUNT(*) AS total FROM users u WHERE '+where).bind(...args).first();
    const rows=await env.DB.prepare(`SELECT u.id,u.email,u.name,u.role,u.chat_locked,(SELECT COUNT(*) FROM comments c WHERE c.user_id=u.id AND c.status='approved') AS comment_count,(SELECT COUNT(*) FROM likes l WHERE l.user_id=u.id) AS like_count FROM users u WHERE ${where} ORDER BY u.created_at ${direction},u.id ${direction} LIMIT ? OFFSET ?`).bind(...args,limit,offset).all();return json({users:rows.results,total:Number(totalRow?.total)||0,limit,offset,query})
   }
   if(route==='admin/locked-users'&&request.method==='POST'){
    const requested=Number(body.limit),limit=[10,20,50].includes(requested)?requested:10,offset=Math.max(0,Math.min(100000,Number.parseInt(body.offset,10)||0)),query=clean(body.query).slice(0,100).toLowerCase(),term='%'+query+'%',where="u.chat_locked=1 AND (?='' OR lower(u.name) LIKE ? OR lower(u.email) LIKE ?)",totalRow=await env.DB.prepare('SELECT COUNT(*) AS total FROM users u WHERE '+where).bind(query,term,term).first();
    const rows=await env.DB.prepare(`SELECT u.id,u.name,u.email,u.role,u.chat_locked,u.chat_lock_reason,u.chat_locked_at,(SELECT COUNT(*) FROM comments c WHERE c.user_id=u.id AND c.status='approved') AS comment_count,(SELECT COUNT(*) FROM likes l WHERE l.user_id=u.id) AS like_count FROM users u WHERE ${where} ORDER BY u.chat_locked_at DESC,u.id DESC LIMIT ? OFFSET ?`).bind(query,term,term,limit,offset).all();return json({users:rows.results,total:Number(totalRow?.total)||0,limit,offset});
   }
   if(route==='admin/delete-user-comments'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Chỉ chủ website mới được xóa toàn bộ chat của tài khoản.'},403);
    const userId=clean(body.userId);if(!userId)return json({error:'Hãy chọn tài khoản cần xóa chat.'},400);
    const target=await env.DB.prepare('SELECT id,name,email FROM users WHERE id=?').bind(userId).first();if(!target)return json({error:'Không tìm thấy tài khoản.'},404);
    const row=await env.DB.prepare('SELECT COUNT(*) AS total FROM comments WHERE user_id=?').bind(userId).first(),total=Number(row?.total)||0;
    if(body.confirm!==true)return json({user:target,total});
    if(!Number.isInteger(body.expectedCount)||body.expectedCount!==total)return json({error:'Số tin nhắn đã thay đổi. Hãy kiểm tra và xác nhận lại.'},409);
    if(!total)return json({ok:true,deleted:0});
    await env.DB.batch([
     env.DB.prepare('DELETE FROM reports WHERE comment_id IN (SELECT id FROM comments WHERE user_id=?)').bind(userId),
     env.DB.prepare("DELETE FROM likes WHERE target_type='comment' AND target_id IN (SELECT id FROM comments WHERE user_id=?)").bind(userId),
     env.DB.prepare('UPDATE comments SET parent_id=NULL WHERE parent_id IN (SELECT id FROM comments WHERE user_id=?)').bind(userId),
     env.DB.prepare('DELETE FROM comments WHERE user_id=?').bind(userId),
     env.DB.prepare('INSERT INTO admin_audit(id,action,actor_type,actor_user_id,actor_label,target_user_id,target_page,details) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'comment_deleted','owner_token',null,'Chủ website',userId,'/nguyen-minh-duy/',JSON.stringify({accountName:target.name,email:target.email,bulk:true,deletedCount:total,sourcePage:'/nguyen-minh-duy/'}))
    ]);return json({ok:true,deleted:total});
   }
   if(route==='admin/set-role'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Chỉ chủ website mới được cấp hoặc gỡ quyền quản trị.'},403);
    const email=clean(body.email).toLowerCase(),role=body.role;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!['member','admin'].includes(role))return json({error:'Nhập email hợp lệ và chọn một quyền.'},400);
    const target=await env.DB.prepare('SELECT id,role FROM users WHERE lower(email)=?').bind(email).first();
    if(!target)return json({error:'Chưa tìm thấy tài khoản này. Người đó cần đăng nhập Google trên website ít nhất một lần trước.'},404);
    if(target.role==='admin'&&role==='member'){
     const admins=await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE role='admin'").first();
     if(Number(admins?.count)<=1)return json({error:'Không thể gỡ quyền quản trị cuối cùng.'},400);
    }
    await env.DB.prepare("UPDATE users SET role=?,updated_at=datetime('now') WHERE id=?").bind(role,target.id).run();
    return json({ok:true,role,email});
   }
   if(route==='admin/set-lock'&&request.method==='POST'){
    const userId=clean(body.userId),locked=body.locked===true;if(!userId)return json({error:'Không xác định được tài khoản cần khóa.'},400);
    const target=await env.DB.prepare('SELECT id,role,name,email FROM users WHERE id=?').bind(userId).first();if(!target)return json({error:'Không tìm thấy tài khoản.'},404);
    if(target.role==='admin'&&locked)return json({error:'Không thể khóa chức năng chat của tài khoản quản trị.'},400);
    if(locked)await env.DB.prepare("UPDATE users SET chat_locked=1,chat_lock_reason=?,chat_locked_at=datetime('now'),chat_locked_by=?,updated_at=datetime('now') WHERE id=?").bind(clean(body.reason).slice(0,240)||'Vi phạm quy tắc cộng đồng',adminUser?.id||null,userId).run();
    else await env.DB.prepare("UPDATE users SET chat_locked=0,chat_lock_reason=NULL,chat_locked_at=NULL,chat_locked_by=NULL,updated_at=datetime('now') WHERE id=?").bind(userId).run();
    const sourcePage=pageOK(body.page)?body.page:'/quan-tri/';
    await env.DB.prepare('INSERT INTO admin_audit(id,action,actor_type,actor_user_id,actor_label,target_user_id,target_page,details) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),locked?'chat_locked':'chat_unlocked',ownerAuthorized?'owner_token':'admin',ownerAuthorized?null:adminUser.id,ownerAuthorized?'Chủ website':adminUser.email,userId,sourcePage,JSON.stringify({name:target.name,email:target.email,reason:locked?(clean(body.reason).slice(0,240)||'Vi phạm quy tắc cộng đồng'):'',sourcePage})).run();
    return json({ok:true,chatLocked:locked});
   }
   if(route==='admin/delete'&&request.method==='POST'&&typeof body.id==='string'){
    const row=await env.DB.prepare('SELECT c.id,c.parent_id,c.user_id,c.name,c.page,c.status,c.body,p.name AS parent_name,u.name AS account_name,u.email AS account_email FROM comments c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN comments p ON p.id=c.parent_id WHERE c.id=?').bind(body.id).first();if(!row)return json({error:'Không tìm thấy bình luận.'},404);
    await env.DB.prepare('WITH RECURSIVE thread(id) AS (SELECT id FROM comments WHERE id=? UNION ALL SELECT c.id FROM comments c JOIN thread t ON c.parent_id=t.id) DELETE FROM reports WHERE comment_id IN (SELECT id FROM thread)').bind(row.id).run();
    await env.DB.prepare("WITH RECURSIVE thread(id) AS (SELECT id FROM comments WHERE id=? UNION ALL SELECT c.id FROM comments c JOIN thread t ON c.parent_id=t.id) DELETE FROM likes WHERE target_type='comment' AND target_id IN (SELECT id FROM thread)").bind(row.id).run();
    await env.DB.prepare('WITH RECURSIVE thread(id) AS (SELECT id FROM comments WHERE id=? UNION ALL SELECT c.id FROM comments c JOIN thread t ON c.parent_id=t.id) DELETE FROM comments WHERE id IN (SELECT id FROM thread)').bind(row.id).run();
    await env.DB.prepare('INSERT INTO admin_audit(id,action,actor_type,actor_user_id,actor_label,target_user_id,target_comment_id,target_page,details) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'comment_deleted',ownerAuthorized?'owner_token':'admin',ownerAuthorized?null:adminUser.id,ownerAuthorized?'Chủ website':adminUser.email,row.user_id||null,row.id,row.page,JSON.stringify({name:row.name,accountName:row.account_name,email:row.account_email,body:row.body,parentName:row.parent_name||null,parent:Boolean(row.parent_id),threadDeleted:!row.parent_id,status:row.status})).run();return json({ok:true})
   }
   if(route==='admin/audit'&&request.method==='POST'){
    if(!ownerAuthorized)return json({error:'Nhật ký kiểm duyệt chỉ dành cho chủ website.'},403);
    const direction=body.sort==='oldest'?'ASC':'DESC';
    const requested=Number(body.limit),limit=[10,20,50].includes(requested)?requested:10,offset=Math.max(0,Math.min(100000,Number.parseInt(body.offset,10)||0)),query=clean(body.query).slice(0,100).toLowerCase(),action=clean(body.action)||'all',category=clean(body.category)||'all',term=`%${query}%`;
    const actionSql={all:'1=1',comment_deleted:"a.action='comment_deleted'",chat_locked:"a.action='chat_locked'",chat_unlocked:"a.action='chat_unlocked'"}[action]||'1=1';
    const categorySql={all:'1=1',film:"a.target_page='/phim/'",novel:"(a.target_page='/truyen/' OR a.target_page LIKE '/truyen/%')",encyclopedia:"(a.target_page='/bach-khoa/' OR a.target_page LIKE '/bach-khoa/%' OR a.target_page='/nhan-vat/' OR a.target_page LIKE '/nhan-vat/%' OR a.target_page='/canh-gioi/' OR a.target_page LIKE '/canh-gioi/%')",community:"a.target_page='/cong-dong/'"}[category]||'1=1';
    const where=`${actionSql} AND ${categorySql} AND (?='' OR lower(a.actor_label) LIKE ? OR lower(a.details) LIKE ? OR lower(COALESCE(a.target_comment_id,'')) LIKE ?)`;
    const totalRow=await env.DB.prepare(`SELECT COUNT(*) AS total FROM admin_audit a WHERE ${where}`).bind(query,term,term,term).first();
    const rows=await env.DB.prepare(`SELECT a.id,a.action,a.actor_type,a.actor_label,a.target_user_id,a.target_comment_id,COALESCE(a.target_page,CASE WHEN a.action IN ('chat_locked','chat_unlocked') THEN '/quan-tri/' END) AS target_page,a.details,a.created_at,u.name AS target_user_name,u.email AS target_user_email FROM admin_audit a LEFT JOIN users u ON u.id=a.target_user_id WHERE ${where} ORDER BY julianday(a.created_at) ${direction},a.id ${direction} LIMIT ? OFFSET ?`).bind(query,term,term,term,limit,offset).all();
    return json({events:rows.results,total:Number(totalRow?.total)||0,limit,offset,query,action,category});
   }
   if(route==='admin/reports'){const rows=await env.DB.prepare('SELECT * FROM reports ORDER BY created_at DESC LIMIT 100').all();return json({reports:rows.results})}
   return json({error:'Không tìm thấy.'},404)
  }
 const messageUser=route==='comments'&&request.method==='POST'?await currentUser(env,request):null;
 if(route==='comments'&&request.method==='POST'&&!messageUser)return json({error:'Hãy đăng nhập Google với email đã xác minh để bình luận.'},401);
 if(messageUser&&messageUser.chat_locked)return json({error:'Tài khoản của bạn đã bị khóa chức năng bình luận và trả lời.'},403);
 if(!env.RATE_LIMIT_SALT)return json({error:'Chưa cấu hình bảo vệ cộng đồng.'},503);if(!await rate(env,request,'community',12))return json({error:'Bạn thao tác quá nhanh. Vui lòng thử lại sau 10 phút.'},429);if(!await turnstile(env,request,clean(body.turnstileToken)))return json({error:'Xác minh chống spam không thành công.'},403);
 if(route==='comments'&&request.method==='POST'){const user=messageUser;const page=clean(body.page),content=clean(body.body),parent=clean(body.parentId);if(!pageOK(page)||content.length<3||content.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(content))return json({error:'Bình luận phải dài 3–2000 ký tự.'},400);if(containsProhibitedLanguage(content))return json({error:'Bình luận chưa được gửi vì có từ ngữ không phù hợp. Vui lòng chỉnh sửa rồi thử lại.'},400);if(parent){const row=await env.DB.prepare("SELECT id FROM comments WHERE id=? AND status IN ('approved','pending')").bind(parent).first();if(!row)return json({error:'Chỉ có thể trả lời bình luận gốc đã đăng.'},400)}const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO comments(id,page,parent_id,user_id,name,body,status,created_at) VALUES(?,?,?,?,?,?,'approved',?)").bind(id,page,parent||null,user.id,user.name,content,new Date().toISOString()).run();return json({id,status:'approved',message:'Bình luận đã được đăng.'},201)}
 if(route==='reports'&&request.method==='POST'){const user=await currentUser(env,request);if(!user)return json({error:'Hãy đăng nhập trước khi báo cáo.'},401);const reason=clean(body.reason);if(typeof body.commentId!=='string'||reason.length<5||reason.length>500)return json({error:'Lý do báo cáo phải có 5–500 ký tự.'},400);const row=await env.DB.prepare("SELECT id FROM comments WHERE id=? AND status='approved'").bind(body.commentId).first();if(!row)return json({error:'Không tìm thấy bình luận.'},404);await env.DB.prepare('INSERT INTO reports(id,comment_id,reason) VALUES(?,?,?)').bind(crypto.randomUUID(),body.commentId,reason).run();return json({ok:true},201)}return json({error:'Không tìm thấy.'},404)}
export async function onRequest(context){try{return await handle(context)}catch(error){console.error('API error',error?.name);return json({error:'Dịch vụ tạm thời chưa sẵn sàng.'},503)}}
