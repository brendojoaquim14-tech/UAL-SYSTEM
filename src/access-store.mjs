import {hash,passwordCheck} from './credentials.mjs';
import {can,assertGrant,deny,validatePermissions,permissionKeys} from './access.mjs';
export function createAccessStore(transaction){
 const stale=()=>deny('Registro atualizado em outra sessão. Reabra a tela antes de editar.',409);
 const snapshot=p=>({name:p.name,active:p.active,permissions:p.permissions,system_admin:p.system_admin});
 async function actorInside(client,actorId,key){
  // Serialize user/profile administration, including last-administrator checks.
  await client.query('LOCK TABLE profiles IN EXCLUSIVE MODE');
  await client.query('LOCK TABLE users IN EXCLUSIVE MODE');
  const actor=(await client.query('SELECT u.id,u.name,u.profile_id,u.must_change_password,p.active,p.permissions,p.system_admin FROM users u JOIN profiles p ON p.id=u.profile_id WHERE u.id=$1',[actorId])).rows[0];
  if(actor?.must_change_password)deny('Altere sua senha para acessar o sistema.',403);
  if(!actor?.active||!can(actor,key))deny('Seu perfil não permite esta operação.',403);
  return actor;
 }
 async function audit(client,actor,action,entity,id,previous,current){
  await client.query('INSERT INTO audit(actor,action,entity,record,previous,current) VALUES($1,$2,$3,$4,$5,$6)',[actor.name,action,entity,id,previous?JSON.stringify(previous):null,current?JSON.stringify(current):null]);
 }
 return {
  async login(body){return transaction(async client=>{
   const name=String(body.name||'').trim();if(!name||name.length>100)deny('Informe um usuário válido.');
   const u=(await client.query('SELECT u.*,p.active FROM users u JOIN profiles p ON p.id=u.profile_id WHERE lower(u.name)=lower($1) FOR SHARE OF u,p',[name])).rows[0];
   if(!u?.active||typeof body.pass!=='string'||body.pass.length>200||await hash(body.pass,u.salt)!==u.hash)deny('Usuário ou senha incorretos.',401);
   const token=crypto.randomUUID();await client.query('INSERT INTO sessions VALUES($1,$2,$3)',[token,u.id,Date.now()+28800000]);return {token};
  })},
  async changePassword(body,userId,token){return transaction(async client=>{
   const u=(await client.query('SELECT u.*,p.active FROM users u JOIN profiles p ON p.id=u.profile_id JOIN sessions s ON s.uid=u.id WHERE u.id=$1 AND s.token=$2 AND s.expires>$3 FOR UPDATE OF u',[userId,token,Date.now()])).rows[0];
   if(!u?.active)deny('Entre para continuar.',401);
   if(typeof body.old!=='string'||body.old.length>200||await hash(body.old,u.salt)!==u.hash)deny('Senha atual incorreta.');
   passwordCheck(body.pass);
   if(u.must_change_password&&body.confirm!==body.pass)deny('A confirmação da nova senha não confere.');
   if(await hash(body.pass,u.salt)===u.hash)deny('Escolha uma senha diferente da senha atual.');
   const salt=crypto.randomUUID();
   await client.query('UPDATE users SET salt=$1,hash=$2,must_change_password=false,version=version+1 WHERE id=$3',[salt,await hash(body.pass,salt),userId]);
   await client.query('DELETE FROM sessions WHERE uid=$1 AND token<>$2',[userId,token]);
   await audit(client,u,'Troca de senha','Usuários',userId,{must_change_password:u.must_change_password},{must_change_password:false});
   return {ok:true};
  })},
  async saveProfile(body,actorId){
   return transaction(async client=>{
    const actor=await actorInside(client,actorId,'profiles.manage');
    const old=body.id?(await client.query('SELECT * FROM profiles WHERE id=$1',[body.id])).rows[0]:null;
    if(body.id&&!old)deny('Perfil inexistente.',404);
    if(old&&old.version!==body.version)stale();
    if(old?.system_admin)deny('O perfil Administrador é protegido e mantém acesso completo.');
    if(body.delete===true){
     if(!old)deny('Selecione um perfil.');
     if((await client.query('SELECT id FROM users WHERE profile_id=$1 LIMIT 1',[old.id])).rows.length)deny('Este perfil possui usuários vinculados. Reatribua os usuários antes de excluir.',409);
     await client.query('DELETE FROM profiles WHERE id=$1',[old.id]);
     await audit(client,actor,'Exclusão','Perfis',old.id,snapshot(old),null);
     return {id:old.id};
    }
    const name=String(body.name||'').trim();
    if(!name||name.length>100||typeof body.active!=='boolean')deny('Informe o nome e a situação do perfil.');
    const permissions=validatePermissions(body.permissions);
    const current={name,active:body.active,permissions,system_admin:false};
    assertGrant(actor,current);
    if(old?.id===actor.profile_id&&(!current.active||!permissions.includes('profiles.manage')))deny('Mantenha seu acesso à administração de perfis.');
    const result=old?
     await client.query('UPDATE profiles SET name=$1,active=$2,permissions=$3,version=version+1 WHERE id=$4 RETURNING id',[name,body.active,JSON.stringify(permissions),old.id]):
     await client.query('INSERT INTO profiles(name,active,permissions) VALUES($1,$2,$3) RETURNING id',[name,body.active,JSON.stringify(permissions)]);
    const id=result.rows[0].id;
    await audit(client,actor,old?'Alteração':'Inclusão','Perfis',id,old?snapshot(old):null,current);
    return {id};
   });
  },
  async saveUser(body,actorId,password){
   return transaction(async client=>{
    const actor=await actorInside(client,actorId,'users.manage');
    const old=body.id?(await client.query('SELECT id,name,display_name,role,profile_id,version,must_change_password FROM users WHERE id=$1',[body.id])).rows[0]:null;
    if(body.id&&!old)deny('Usuário inexistente.',404);
    if(old&&old.version!==body.version)stale();
    if(body.must_change_password!==undefined&&typeof body.must_change_password!=='boolean')deny('Confira a opção de troca de senha.');
    const mustChange=body.must_change_password??old?.must_change_password??false;
    const name=String(body.name||'').trim();
    const displayName=body.display_name??old?.display_name??name;
    if(typeof displayName!=='string'||!displayName.trim()||displayName.trim().length>150)deny('Informe um nome de até 150 caracteres.');
    if(!name||name.length>100||!Number.isSafeInteger(body.profile_id))deny('Informe o usuário e um perfil válido.');
    const profile=(await client.query('SELECT * FROM profiles WHERE id=$1',[body.profile_id])).rows[0];
    if(!profile?.active)deny('Selecione um perfil ativo.');
    assertGrant(actor,profile);
    if(old?.id===actor.id&&old.profile_id!==profile.id)deny('Não altere seu próprio perfil de acesso.');
    if(old){
     const previousProfile=(await client.query('SELECT * FROM profiles WHERE id=$1',[old.profile_id])).rows[0];
     if(previousProfile?.system_admin&&!actor.system_admin)deny('Somente administradores podem alterar outro administrador.',403);
     if(previousProfile?.system_admin&&!profile.system_admin){
      const admins=await client.query('SELECT u.id FROM users u JOIN profiles p ON p.id=u.profile_id WHERE p.system_admin=true AND p.active=true');
      if(admins.rows.length<=1)deny('Mantenha ao menos um administrador ativo.');
     }
    }
    const role=profile.system_admin?'Administrador':'Consulta';
    const result=old?
     await client.query('UPDATE users SET name=$1,role=$2,profile_id=$3,must_change_password=$4,display_name=$5,version=version+1 WHERE id=$6 RETURNING id',[name,role,profile.id,mustChange,displayName.trim(),old.id]):
     await client.query('INSERT INTO users(name,role,profile_id,salt,hash,must_change_password,display_name) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[name,role,profile.id,password.salt,password.hash,mustChange,displayName.trim()]);
    const id=result.rows[0].id;
    if(old&&password){await client.query('UPDATE users SET salt=$1,hash=$2 WHERE id=$3',[password.salt,password.hash,id]);await client.query('DELETE FROM sessions WHERE uid=$1',[id]);}
    await audit(client,actor,old?'Alteração':'Inclusão','Usuários',id,old,{name,display_name:displayName.trim(),profile_id:profile.id,profile:profile.name,must_change_password:mustChange,password_reset:!!password});
    return {id};
   });
  }
 };
}

