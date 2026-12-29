import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/api/[[path]].js';

const db = new DatabaseSync(':memory:');
for (const file of ['schema.sql','migrations/0013_projector_activation.sql','migrations/0014_projector_customer_name.sql','migrations/0015_projector_activation_lock.sql','migrations/0016_projector_machine_name.sql']) db.exec(readFileSync(new URL('../db/'+file, import.meta.url),'utf8'));
const DB = {
  async batch(statements) { return Promise.all(statements.map(statement=>statement.run())); },
  prepare(sql) {
    const statement = db.prepare(sql);
    const bound = (...args) => ({
      async run() { return {meta:statement.run(...args)}; },
      async first() { return statement.get(...args); },
      async all() { return {results:statement.all(...args)}; }
    });
    return {...bound(),bind:bound};
  }
};
const keys = () => generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const signer = keys();
const env = {DB, ADMIN_TOKEN:'activation-test-owner-secret', RATE_LIMIT_SALT:'test-rate-salt',
  ACTIVATION_SIGNING_KEY:signer.privateKey.export({type:'pkcs8',format:'der'}).toString('base64url')};
const expiry = Math.floor(Date.now()/1000)+600;
const mac = createHmac('sha256',env.ADMIN_TOKEN).update('owner-session:'+expiry).digest('base64url');
const owner = {Cookie:'mtk_owner_session='+expiry+'.'+mac, Origin:'https://example.test'};
const deviceKey = () => keys().publicKey.export({type:'spki',format:'der'}).toString('base64url');
const data = {publicKey:deviceKey(),model:'rs-pro-2'};

async function request(path, body, headers) {
  const response = await onRequest({env,request:new Request('https://example.test/api/'+path,{
    method:body ? 'POST' : 'GET',
    headers:{'Content-Type':'application/json',...headers},
    body:body ? JSON.stringify(body) : undefined
  })});
  return [response.status,await response.json()];
}
const [registered,pending] = await request('activation/device',data);
assert.equal(registered,200);
assert.equal(pending.status,'pending');
assert.match(pending.code,/^[A-F0-9]{16}$/);
assert.equal((await request('admin/activation',{code:pending.code,days:null}))[0],401);
assert.equal((await request('admin/activation',{code:pending.code,days:null},{...owner,Origin:'https://other.test'}))[0],403);
assert.equal((await request('admin/activation?code='+pending.code,null,owner))[1].devices[0].model,'rs-pro-2');
assert.equal((await request('admin/activation',{code:pending.code,days:null,customerName:'  Nguyễn Văn A  '},owner))[0],200);
assert.equal((await request('admin/activation',{code:pending.code,days:10},owner))[0],409);
assert.equal((await request('activation/device',{...data,model:'z7x'}))[0],409);
const approved = (await request('activation/device',data))[1];
const [payload,sig] = approved.license.split('.').map(part => Buffer.from(part,'base64url'));
assert(verify('sha256',payload,signer.publicKey,sig));
assert.equal(JSON.parse(payload).exp,null);
assert(!Object.hasOwn(JSON.parse(payload),'customer_name'));
assert(!Object.hasOwn(approved,'customer_name'));
const list = (await request('admin/activation',null,owner))[1];
assert.equal(list.pending.length,0);
assert.equal(list.approved[0].customer_name,'Nguyễn Văn A');
assert.equal(list.approved[0].code,pending.code);
const rename = {action:'rename',code:pending.code,customerName:'Tên mới'};
assert.equal((await request('admin/activation',rename))[0],401);
assert.equal((await request('admin/activation',rename,owner))[0],200);
assert.equal((await request('admin/activation?code='+pending.code,null,owner))[1].devices[0].customer_name,'Tên mới');
assert.equal((await request('activation/device',data))[1].license,approved.license);
assert(Number.isInteger(approved.serverTime));
const check = {...data,action:'check'};
const lock = {action:'lock',code:pending.code};
assert.equal((await request('admin/activation',lock))[0],401);
assert.equal((await request('admin/activation',lock,owner))[0],200);
assert.equal((await request('admin/activation?code='+pending.code,null,owner))[1].devices[0].locked,1);
assert.equal((await request('activation/device',check))[1].status,'locked');
assert.equal((await request('activation/device',data))[1].license,null);
assert.equal((await request('admin/activation',{...lock,action:'unlock'},owner))[0],200);
assert.equal((await request('activation/device',check))[1].license,approved.license);
const timed = {publicKey:deviceKey(),model:'play-3'};
const timedCode = (await request('activation/device',timed))[1].code;
assert.equal((await request('admin/activation',{code:timedCode,days:7},owner))[0],200);
const timedLicense = (await request('activation/device',timed))[1];
const claims = JSON.parse(Buffer.from(timedLicense.license.split('.')[0],'base64url'));
assert.equal(claims.exp-claims.iat,7*86400);
console.log('Projector activation: request, owner cookie, origin checks, permanent and timed signatures passed');

// Filters must apply before pagination, including pending devices beyond the old 50-row cap.
for (let i=0;i<85;i++) db.prepare('INSERT INTO projector_activations (fingerprint,code,model,created,approved,expires,customer_name) VALUES (?,?,?,?,?,?,?)').run('filter-'+i,('F'+i.toString(16)).padStart(16,'0').toUpperCase(),i%2?'z7x':'rs-pro-2',1000+i,i<25?2000+i:null,i<25?(i%2?1:null):null,'Khách '+i);
const [filteredStatus,filtered] = await request('admin/activation?q=Khách&model=rs-pro-2&pageSize=10&sort=asc',null,owner);
assert.equal(filteredStatus,200);assert.equal(filtered.approvedTotal,13);assert.equal(filtered.pendingTotal,30);assert.equal(filtered.approved.length,10);assert.equal(filtered.approvedPages,2);assert(filtered.approved.every(d=>d.model==='rs-pro-2'));
const second = (await request('admin/activation?q=Khách&model=rs-pro-2&pageSize=10&approvedPage=2&sort=asc',null,owner))[1];
assert.equal(second.approved.length,3);assert(!second.approved.some(d=>filtered.approved.some(first=>first.code===d.code)));
const expired = (await request('admin/activation?q=Khách&duration=expired',null,owner))[1];assert.equal(expired.approvedTotal,12);assert.equal(expired.pendingTotal,0);
const empty = (await request('admin/activation?q=not-found&approvedPage=99',null,owner))[1];assert.equal(empty.approvedTotal,0);assert.equal(empty.approvedPage,1);
assert.equal((await request('admin/activation?model=unknown',null,owner))[0],400);assert.equal((await request('admin/activation?pageSize=1000',null,owner))[0],400);
console.log('Activation filters: search, model, expiry, counts, page sizes and pagination passed');

const laterPending=(await request('admin/activation?q=Khách&model=rs-pro-2&pageSize=10&pendingPage=3&sort=asc',null,owner))[1];assert.equal(laterPending.pendingPage,3);assert.equal(laterPending.pending.length,10);assert(!laterPending.pending.some(d=>filtered.pending.some(first=>first.code===d.code)));

const erase = {action:'delete',code:pending.code};
assert.equal((await request('admin/activation',erase))[0],401);
assert.equal((await request('admin/activation',erase,{...owner,Origin:'https://other.test'}))[0],403);
assert.equal((await request('admin/activation',erase,owner))[0],200);
assert.equal((await request('admin/activation',erase,owner))[0],404);
assert.equal((await request('admin/activation?code='+pending.code,null,owner))[1].devices.length,0);
const restarted = (await request('activation/device',data))[1];
assert.equal(restarted.status,'pending');
assert.notEqual(restarted.code,pending.code);
assert(verify('sha256',payload,signer.publicKey,sig));
console.log('Deleting a record preserves the validity of a previously issued offline signature.');
const deletedDevice = {publicKey:deviceKey(),model:'z7x'};
const deleteCode = (await request('activation/device',deletedDevice))[1].code;
assert.equal((await request('admin/activation',{code:deleteCode,days:null},owner))[0],200);
assert.equal((await request('admin/activation',{action:'delete',code:deleteCode},owner))[0],200);
assert.equal((await request('activation/device',{...deletedDevice,action:'check'}))[1].status,'revoked');
assert.equal((await request('admin/activation?code='+deleteCode,null,owner))[1].devices.length,0);
assert.equal((await request('activation/device',deletedDevice))[1].status,'pending');
console.log('Activation recheck: lock, unlock, and deletion passed');
const editable = {publicKey:deviceKey(),model:'rs-pro-2'};
const editableCode = (await request('activation/device',editable))[1].code;
const durationChange = {action:'duration',code:editableCode,days:7};
assert.equal((await request('admin/activation',durationChange,owner))[0],409);
assert.equal((await request('admin/activation',{code:editableCode,days:null,customerName:'Khách kiểm thử'},owner))[0],200);
const beforeEdit = (await request('admin/activation?code='+editableCode,null,owner))[1].devices[0];
assert.equal((await request('admin/activation',durationChange))[0],401);
assert.equal((await request('admin/activation',durationChange,{...owner,Origin:'https://other.test'}))[0],403);
assert.equal((await request('admin/activation',{...durationChange,days:0},owner))[0],400);
const [editedStatus, edited] = await request('admin/activation',durationChange,owner);
assert.equal(editedStatus,200);
const afterEdit = (await request('admin/activation?code='+editableCode,null,owner))[1].devices[0];
assert.equal(afterEdit.customer_name,beforeEdit.customer_name);
assert.equal(afterEdit.approved,beforeEdit.approved);
assert.equal(afterEdit.expires,edited.expires);
const editedLicense = (await request('activation/device',{...editable,action:'check'}))[1].license;
const [newPayload,newSignature] = editedLicense.split('.').map(part => Buffer.from(part,'base64url'));
assert(verify('sha256',newPayload,signer.publicKey,newSignature));
assert.equal(JSON.parse(newPayload).exp,edited.expires);
assert.equal((await request('admin/activation',{action:'lock',code:editableCode},owner))[0],200);
assert.equal((await request('admin/activation',{...durationChange,days:null},owner))[1].expires,null);
assert.equal((await request('activation/device',{...editable,action:'check'}))[1].status,'locked');
console.log('Activation duration: edit active license, keep approval and lock, publish a new signature passed');
assert.equal((await request('admin/activation',{action:'rename',code:timedCode,customerName:'Tên khách',machineName:'Máy phòng khách'},owner))[0],200);
const named=(await request('admin/activation?code='+timedCode,null,owner))[1].devices[0];assert.equal(named.machine_name,'Máy phòng khách');assert.equal(named.model,timed.model);assert.equal((await request('activation/device',timed))[1].license,timedLicense.license);
assert.equal((await request('admin/activation?q=Máy phòng khách',null,owner))[1].approvedTotal,1);
assert.equal((await request('admin/activation',{action:'rename',code:timedCode,customerName:'Tên khách',machineName:'x'.repeat(101)},owner))[0],400);

db.exec('ALTER TABLE projector_activations DROP COLUMN machine_name');assert.equal((await request('admin/activation',null,owner))[0],200);assert(db.prepare('PRAGMA table_info(projector_activations)').all().some(c=>c.name==='machine_name'));console.log('Machine names: save, search, validation, license preservation and legacy schema upgrade passed');


const xm13d = {publicKey:deviceKey(),model:'h3s-new'};
const [xm13dStatus,xm13dPending] = await request('activation/device',xm13d);
assert.equal(xm13dStatus,200);
assert.equal(xm13dPending.status,'pending');
const [,xm13dList] = await request('admin/activation?model=h3s-new',null,owner);
assert(xm13dList.pending.some(device => device.code === xm13dPending.code && device.model === 'h3s-new'));
assert.equal((await request('admin/activation',{code:xm13dPending.code,days:2},owner))[0],200);
const [,xm13dApproved] = await request('activation/device',xm13d);
assert.equal(xm13dApproved.status,'approved');
const [xm13dPayload,xm13dSignature] = xm13dApproved.license.split('.').map(part => Buffer.from(part,'base64url'));
assert(verify('sha256',xm13dPayload,signer.publicKey,xm13dSignature));
assert.equal(JSON.parse(xm13dPayload).model,'h3s-new');
console.log('H3S New XM13D registration, filter, approval and signature passed');
