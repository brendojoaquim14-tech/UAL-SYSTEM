export const permissionGroups=[
 {label:'Dashboard',items:[['home.view','Visualizar totais']]},
 {label:'Campo / Cadastro',items:[['products.view','Visualizar produtos'],['products.write','Cadastrar e editar produtos'],['areas.view','Visualizar áreas e podas'],['areas.write','Cadastrar e editar áreas e podas']]},
 {label:'Campo / Produção',items:[['apps.view','Visualizar aplicações'],['apps.write','Cadastrar e editar aplicações']]},
 {label:'Usuários e permissões',items:[['users.manage','Gerenciar usuários'],['profiles.manage','Gerenciar perfis'],['audit.view','Consultar log de alterações']]}
];
export const permissionKeys=permissionGroups.flatMap(g=>g.items.map(([key])=>key));
export const defaultProfiles=[
 {name:'Administrador',system_admin:true,permissions:permissionKeys},
 {name:'Operador',system_admin:false,permissions:permissionKeys.filter(k=>!k.startsWith('users.')&&!k.startsWith('profiles.')&&!k.startsWith('audit.'))},
 {name:'Consulta',system_admin:false,permissions:['home.view','products.view','areas.view','apps.view']}
];
export const deny=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export function validatePermissions(value){
 if(!Array.isArray(value)||value.some(k=>!permissionKeys.includes(k)))deny('Revise as permissões do perfil.');
 const keys=[...new Set(value)];
 for(const key of keys)if(key.endsWith('.write')&&!keys.includes(key.replace('.write','.view')))deny('A permissão de editar exige visualizar o mesmo cadastro.');
 if(keys.includes('apps.view')&&(!keys.includes('areas.view')||!keys.includes('products.view')))deny('Aplicações exigem visualização de áreas e produtos para identificar seus vínculos.');
 return keys;
}
export function can(user,key){return !!user&&(user.system_admin===true||user.permissions?.includes(key));}
export function assertGrant(actor,profile){
 if(actor.system_admin)return;
 if(profile.system_admin||profile.permissions.some(k=>!actor.permissions.includes(k)))deny('Você só pode atribuir permissões que possui.',403);
}
