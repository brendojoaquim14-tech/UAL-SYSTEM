export const permissionGroups=[
 {label:'Dashboard',path:['Dashboard'],items:[['home.view','Visualizar totais']]},
 {label:'Produtos',path:['Campo','Cadastro','Produtos'],items:[['products.view','Visualizar produtos'],['products.write','Cadastrar e editar produtos']]},
 {label:'Áreas',path:['Campo','Cadastro','Áreas'],items:[['areas.view','Visualizar áreas e podas'],['areas.write','Cadastrar e editar áreas e podas']]},
 {label:'Métricas',path:['Campo','Cadastro','Métricas'],items:[['metrics.view','Visualizar métricas'],['metrics.write','Cadastrar e editar métricas']]},
 {label:'Fitossanitário',path:['Campo','Produção','Fitossanitário'],items:[['apps.view','Visualizar aplicações'],['apps.write','Cadastrar e editar aplicações']]},
 {label:'Equipe de produção',path:['Campo','Cadastro','Equipe de produção'],items:[['crew.view','Consultar equipe'],['crew.write','Cadastrar e editar integrantes']]},
 {label:'Apontamento de produção',path:['Campo','Produção','Apontamento de produção'],items:[['production.view','Consultar apontamentos'],['production.write','Lançar e editar produção']]},
 {label:'Pulverização mecânica',path:['Campo','Produção','Pulverização mecânica'],items:[['apps.view','Visualizar ordens (compartilhado com Fitossanitário)'],['apps.write','Configurar preparo (compartilhado com Fitossanitário)']]},
 {label:'Necessidade × Estoque',path:['Estoque','Necessidade × Estoque'],items:[['stock.view','Visualizar estoque e movimentos'],['stock.write','Contagens e baixas de estoque'],['planning.view','Comparar necessidade e estoque']]},
 {label:'Clientes',path:['Financeiro','Cadastros fiscais','Clientes'],items:[['fiscal.view','Consultar cadastros fiscais'],['fiscal.write','Cadastrar e editar']]},
 {label:'Fornecedores',path:['Financeiro','Cadastros fiscais','Fornecedores'],items:[['fiscal.view','Consultar cadastros fiscais'],['fiscal.write','Cadastrar e editar']]},
 {label:'Produtos fiscais',path:['Financeiro','Cadastros fiscais','Produtos fiscais'],items:[['fiscal.view','Consultar cadastros fiscais'],['fiscal.write','Cadastrar e traduzir produtos']]},
 {label:'Recebimento de notas',path:['Financeiro','Recebimento de notas'],items:[['fiscal.view','Consultar documentos'],['fiscal.write','Importar e buscar documentos']]},
 {label:'Emissão fiscal',path:['Financeiro','Emitir notas'],items:[['fiscal.emit','Preparar emissão de notas']]},
 {label:'Certificado fiscal',path:['Financeiro','Cadastros fiscais','Certificado fiscal'],items:[['fiscal.configure','Configurar certificado A1 e numeração']]},
 {label:'Entrada de notas',path:['Financeiro','Entrada de notas'],items:[['invoices.view','Visualizar notas'],['invoices.write','Importar e confirmar notas'],['invoices.configure','Configurar destinatários aceitos']]},
 {label:'Contas a pagar',path:['Financeiro','Contas a pagar'],items:[['invoices.view','Visualizar contas (compartilhado com Entrada de notas)'],['invoices.pay','Registrar e estornar baixas manuais']]},
 {label:'Usuários',path:['Usuários e permissões','Usuários'],items:[['users.manage','Gerenciar usuários']]},
 {label:'Perfis de acesso',path:['Usuários e permissões','Perfis de acesso'],items:[['profiles.manage','Gerenciar perfis']]},
 {label:'Log de alterações',path:['Usuários e permissões','Log de alterações'],items:[['audit.view','Consultar log de alterações']]}
];
export const permissionKeys=[...new Set(permissionGroups.flatMap(g=>g.items.map(([key])=>key)))];
export const defaultProfiles=[
 {name:'Administrador',system_admin:true,permissions:permissionKeys},
 {name:'Operador',system_admin:false,permissions:permissionKeys.filter(k=>!k.startsWith('users.')&&!k.startsWith('profiles.')&&!k.startsWith('audit.')&&!k.startsWith('invoices.')&&!k.startsWith('fiscal.'))},
 {name:'Consulta',system_admin:false,permissions:['home.view','products.view','areas.view','apps.view']}
];
export const deny=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export function validatePermissions(value){
 if(!Array.isArray(value)||value.some(k=>!permissionKeys.includes(k)))deny('Revise as permissões do perfil.');
 const keys=[...new Set(value)];
 for(const key of keys)if(key.endsWith('.write')&&!keys.includes(key.replace('.write','.view')))deny('A permissão de editar exige visualizar o mesmo cadastro.');
 if(keys.includes('apps.view')&&(!keys.includes('areas.view')||!keys.includes('products.view')))deny('Aplicações exigem visualização de áreas e produtos para identificar seus vínculos.');
 if((keys.includes('metrics.view')||keys.includes('invoices.write'))&&!keys.includes('products.view'))deny('Métricas e vinculação de notas exigem consulta de produtos.');
 if(keys.includes('invoices.configure')&&!keys.includes('invoices.view'))deny('Configuração de destinatários exige consulta de notas.');
 if(keys.includes('invoices.pay')&&!keys.includes('invoices.view'))deny('Baixa de pagamentos exige consulta de notas.');
 if(keys.some(k=>['fiscal.write','fiscal.emit','fiscal.configure'].includes(k))&&!keys.includes('fiscal.view'))deny('Operações fiscais exigem consulta da central.');
 if(keys.includes('stock.view')&&!keys.includes('products.view'))deny('Estoque exige consulta de produtos.');
 if(keys.includes('planning.view')&&(!keys.includes('stock.view')||!keys.includes('apps.view')))deny('Necessidade semanal exige consulta do estoque e do fito.');
 return keys;
}
export function can(user,key){return !!user&&(user.system_admin===true||user.permissions?.includes(key));}
export function assertGrant(actor,profile){
 if(actor.system_admin)return;
 if(profile.system_admin||profile.permissions.some(k=>!actor.permissions.includes(k)))deny('Você só pode atribuir permissões que possui.',403);
}


