/* Data layer: VPS API backend (PostgreSQL via server.js), same-origin.
   Public: Store.loadPublic() -> data object. Admin: Store.admin.* against /api/admin. */
(function(){
var TOK_PREFIX='';
var Store={};
function api(path,opt,tok){
  opt=opt||{};opt.headers=Object.assign({},opt.headers||{});
  if(tok)opt.headers['Authorization']='Bearer '+tok;
  if(opt.body&&typeof opt.body!=='string'){opt.headers['Content-Type']='application/json';opt.body=JSON.stringify(opt.body);}
  return fetch(path,opt).then(function(r){
    return r.json().catch(function(){return{};}).then(function(j){if(!r.ok){var e=new Error(j.message||('HTTP '+r.status));e.status=r.status;throw e;}return j;});
  });
}
Store.loadPublic=function(){
  return fetch('/api/menu?t='+Date.now(),{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();});
};
Store.admin={
  login:function(user,pass){return api('/api/admin/login',{method:'POST',body:{user:user,password:pass}});},
  check:function(tok){return api('/api/admin/menu',{},tok).then(function(){return true;});},
  load:function(tok){return api('/api/admin/menu',{cache:'no-store'},tok).then(function(j){return{data:j.data,sha:null};});},
  uploadImage:function(path,dataUrl,tok){return api('/api/admin/upload',{method:'POST',body:{path:path,dataUrl:dataUrl}},tok);},
  save:function(data,sha,tok){return api('/api/admin/menu',{method:'PUT',body:data},tok).then(function(){return null;});}
};
window.Store=Store;
})();
