import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePermissions,assertGrant,defaultProfiles,can} from '../src/access.mjs';
test('perfis iniciais preservam os acessos anteriores',()=>{
 for(const p of defaultProfiles)assert.deepEqual(validatePermissions(p.permissions),p.permissions);
 assert(can(defaultProfiles[0],'profiles.manage'));
 assert(can(defaultProfiles[1],'areas.write'));
 assert(!can(defaultProfiles[2],'areas.write'));
});
test('dependências de edição e aplicações',()=>{
 assert.throws(()=>validatePermissions(['areas.write']));
 assert.throws(()=>validatePermissions(['apps.view']));
 assert.throws(()=>validatePermissions(['unknown']));
 assert.deepEqual(validatePermissions(['areas.view','areas.view']),['areas.view']);
 assert.deepEqual(validatePermissions(['areas.view','products.view','apps.view']),['areas.view','products.view','apps.view']);
});
test('gerente delegado só pode conceder permissões que possui',()=>{
 const actor={system_admin:false,permissions:['profiles.manage','areas.view']};
 assert.doesNotThrow(()=>assertGrant(actor,{system_admin:false,permissions:['areas.view']}));
 assert.throws(()=>assertGrant(actor,{system_admin:false,permissions:['areas.write']}),{status:403});
 assert.throws(()=>assertGrant(actor,{system_admin:true,permissions:[]}),{status:403});
});
