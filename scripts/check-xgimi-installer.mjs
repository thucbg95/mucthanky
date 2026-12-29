import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {deleteActivationWithTrialHistory,xgimiInstaller} from '../functions/_lib/xgimi-installer.js';
import {ownerSession,onRequest as apiRequest} from '../functions/api/[[path]].js';
import {onRequest} from '../functions/_middleware.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8'));
for (const migration of ['0013_projector_activation.sql','0015_projector_activation_lock.sql']) {
  db.exec(readFileSync(new URL('../db/migrations/'+migration,import.meta.url),'utf8'));
}
const DB = {
  prepare(sql) {
    const statement = db.prepare(sql);
    function bind(...args) {
      return {
        async run() { return {meta:statement.run(...args)}; },
        async first() { return statement.get(...args); }
      };
    }
    return {...bind(),bind};
  },
  async batch(statements) {
    const results=[];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }
};
const env = {DB,ADMIN_TOKEN:'local-test-only',RATE_LIMIT_SALT:'local-test'};
const origin = 'https://example.test';
const expiry = Math.floor(Date.now()/1000)+600;
const cookie = 'mtk_owner_session='+expiry+'.'+createHmac('sha256',env.ADMIN_TOKEN).update('owner-session:'+expiry).digest('base64url');
const now = Math.floor(Date.now()/1000);
async function post(route,body,owner=false) {
  const request = new Request(origin+'/api/'+route,{method:'POST',headers:{
    'Content-Type':'application/json',...(owner ? {Cookie:cookie,Origin:origin} : {})
  },body:JSON.stringify(body)});
  const response = await xgimiInstaller({request,env,route,ownerSession,rate:async()=>true,
    json:(data,status,headers)=>Response.json(data,{status,headers})});
  return [response.status,await response.json()];
}
for (const path of ['/active/','/kids/','/tai-nguyen-xgimi/beta-1/xm03m.enc']) {
  assert.equal((await onRequest({request:new Request(origin+path),env,next:()=>new Response('public shell')})).status,200);
}
const assetsEnv={...env,ASSETS:{fetch(url){
  assert.equal(url.pathname,'/404');
  return new Response('Site 404',{headers:{'Content-Type':'text/html'}});
}}};
assert.equal((await onRequest({request:new Request(origin+'/tai-nguyen-xgimi/'),env:assetsEnv,
  next:()=>new Response('stale index')})).status,404);
const alias = await onRequest({request:new Request(origin+'/kid/'),env,next:()=>new Response('alias')});
assert.equal(alias.headers.get('location'),'/kids/');
const removed = await onRequest({request:new Request(origin+'/tai-nguyen-xgimi/quan-ly/',{headers:{Cookie:cookie}}),env:assetsEnv,next:()=>new Response('stale index')});
assert.equal(removed.status,404);
assert.equal(removed.headers.get('location'),null);
assert.equal(await removed.text(),'Site 404');
const shortcuts = await apiRequest({request:new Request(origin+'/api/admin/private-links',{headers:{Cookie:cookie}}),env});
assert.equal(shortcuts.status,200);
assert.deepEqual((await shortcuts.json()).links.map(link=>link.path),['/active/','/kids/']);
const savedFetch=globalThis.fetch;
try {
  globalThis.fetch=async url=>{
    assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json({success:true,hostname:'example.test',action:'admin_login'});
  };
  const login=await apiRequest({request:new Request(origin+'/api/admin/auth-token',{method:'POST',headers:{
    'Content-Type':'application/json',Origin:origin
  },body:JSON.stringify({username:'test-owner',password:'test-password',turnstileToken:'fixture'})}),
  env:{...env,ADMIN_USERNAME:'test-owner',ADMIN_PASSWORD:'test-password',TURNSTILE_SECRET:'local-fixture'}});
  assert.equal(login.status,200);
  const [shared]=login.headers.getSetCookie().map(value=>value.split(';')[0]);
  for (const route of ['/api/admin/activation','/api/admin/kids-config','/api/admin/private-links']) {
    assert.equal(await ownerSession(new Request(origin+route,{headers:{Cookie:shared}}),env),true);
  }
} finally {
  globalThis.fetch=savedFetch;
}
const logout = await apiRequest({request:new Request(origin+'/api/admin/logout',{method:'POST',headers:{
  Cookie:cookie,'Content-Type':'application/json',Origin:origin
},body:'{}'}),env});
assert.equal(logout.status,200);
const cleared=logout.headers.getSetCookie();
assert.deepEqual(cleared.map(value=>value.split('=')[0]),['mtk_owner_session','mtk_owner_active','mtk_owner_kids','mtk_owner_page']);
assert.ok(cleared.every(value=>value.includes('Max-Age=0')));
const keys = Object.fromEntries(['xm03m','dohko-1650','dohko-1652'].map(id=>[id,randomBytes(24).toString('base64url')]));
assert.equal((await post('admin/xgimi-beta',{keys}))[0],401);
assert.equal((await post('admin/xgimi-beta',{keys},true))[0],200);
const device = generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const publicKey = device.publicKey.export({type:'spki',format:'der'});
const fingerprint = Buffer.from(await crypto.subtle.digest('SHA-256',publicKey)).toString('hex');
async function requestFor(profile='xm03m') {
  const [issued,challenge] = await post('activation/installer',{action:'challenge',profile});
  assert.equal(issued,200);
  const proof = sign('sha256',Buffer.from('cleantv-installer-v1:'+challenge.nonce),device.privateKey).toString('base64url');
  return {action:'redeem',profile,nonce:challenge.nonce,publicKey:publicKey.toString('base64url'),proof};
}
const redeem=async profile=>post('activation/installer',await requestFor(profile));
const request=await requestFor();
const [status,trial]=await post('activation/installer',request);
assert.equal(status,200);
assert.equal(trial.status,'trial');
assert.equal(trial.accessKey,keys.xm03m);
assert.equal(trial.trialEnds-86400,db.prepare('SELECT created FROM projector_activations WHERE fingerprint=?').get(fingerprint).created);
assert.equal((await redeem())[1].trialEnds,trial.trialEnds);
assert.equal((await post('activation/installer',request))[0],409);
assert.equal((await redeem('dohko-1650'))[0],403);
db.prepare('UPDATE projector_activations SET locked=1').run();
assert.equal((await redeem())[0],403);
db.prepare('UPDATE projector_activations SET locked=0').run();
db.prepare('UPDATE xgimi_beta_trial_history SET first_seen=?').run(now-86400);
assert.equal((await redeem())[0],403);
db.prepare('UPDATE projector_activations SET approved=?, license=?, expires=?').run(now,'license',now-1);
assert.equal((await redeem())[0],403);
db.prepare('UPDATE projector_activations SET expires=NULL').run();
const [approved,result]=await redeem();
assert.equal(approved,200);
assert.deepEqual(result,{accessKey:keys.xm03m,status:'approved',code:trial.code});
await deleteActivationWithTrialHistory(DB,trial.code);
assert.equal((await redeem())[0],403);
db.prepare('INSERT INTO projector_activations(fingerprint,code,model,created) VALUES(?,?,?,?)').run(fingerprint,trial.code,'rs-10-pro',now);
assert.equal((await redeem())[0],403);
console.log('Owner pages and device-authorized XGIMI trials, expiration, approval and revocation passed.');
