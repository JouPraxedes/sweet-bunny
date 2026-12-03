// Sweet Bunny · login Google e sincronização com o Firebase (Firestore)
import {initializeApp,getAuth,GoogleAuthProvider,signInWithPopup,signInWithRedirect,getRedirectResult,onAuthStateChanged,signOut,
  initializeFirestore,persistentLocalCache,persistentMultipleTabManager,collection,doc,onSnapshot,writeBatch,getDocs,getDoc,deleteDoc} from './firebase.js';

const firebaseConfig={
  apiKey:"AIzaSyBGINpmm8sthSsYCDic1sThXOanjUvS0yg",
  authDomain:"sweet-bunny-9395.firebaseapp.com",
  projectId:"sweet-bunny-9395",
  storageBucket:"sweet-bunny-9395.firebasestorage.app",
  messagingSenderId:"1073431239787",
  appId:"1:1073431239787:web:c9a64207b7e9e7310c652e"
};

const COLS=['insumos','receitas','vendas','lotes','despesas','perdas','recados'];
const app=initializeApp(firebaseConfig),auth=getAuth(app);
let db;try{db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})})}catch(e){db=initializeFirestore(app,{})}
const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});

const SB=window.SB,$=s=>document.querySelector(s),ov=$('#login'),box=$('#loginbox'),chip=$('#sync');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let last=null,pronto=false,timer=null,subs=[],usuario=null,pend=0,offline=!navigator.onLine;

/* ---------- estado da sincronização ---------- */
function status(){
  const bs=$('#sbsair');if(bs){bs.hidden=!usuario;bs.title=usuario?'Sair da conta ('+usuario.email+')':'Sair da conta'}
  if(!chip)return;let t,s;
  if(!usuario){t='';s='off'}else if(!pronto){t='Conectando…';s='wait'}
  else if(offline){t='Sem internet · salvo no aparelho';s='off'}else if(pend||timer){t='Salvando…';s='wait'}else{t='Sincronizado';s='ok'}
  chip.textContent=t;chip.dataset.s=s;chip.hidden=!t;
}
addEventListener('online',()=>{offline=false;status()});addEventListener('offline',()=>{offline=true;status()});

/* ---------- comparar e enviar ---------- */
const js=x=>JSON.stringify(x);
const mapa=arr=>new Map((arr||[]).map(x=>[String(x.id),js(x)]));
const cfgDoc=D=>({cfg:D.cfg,medidas:D.medidas,contatos:D.contatos,apelidos:D.apelidos,form:D.form,v:D.v||2});
function snap(D){const m={};for(const c of COLS)m[c]=mapa(D[c]);m._cfg=js(cfgDoc(D));return m}
const snapVazio=()=>{const m={};for(const c of COLS)m[c]=new Map();m._cfg='';return m};
function enviar(){
  timer=null;if(!pronto||!last)return;const atual=snap(SB.D),ops=[];
  for(const c of COLS){const a=atual[c],b=last[c];
    for(const [id,j] of a)if(b.get(id)!==j)ops.push(['set',doc(db,c,id),JSON.parse(j)]);
    for(const id of b.keys())if(!a.has(id))ops.push(['del',doc(db,c,id)])}
  if(atual._cfg!==last._cfg)ops.push(['set',doc(db,'config','geral'),JSON.parse(atual._cfg)]);
  last=atual;if(!ops.length){status();return}
  for(let i=0;i<ops.length;i+=400){const b=writeBatch(db);for(const o of ops.slice(i,i+400))o[0]==='set'?b.set(o[1],o[2]):b.delete(o[1]);
    pend++;b.commit().then(()=>{pend--;status()},e=>{pend--;console.error(e);SB.toast(e.code==='permission-denied'?'Sem permissão para salvar na nuvem':'Erro ao salvar na nuvem');status()})}
  status();
}
window.SB_onSave=()=>{if(!pronto)return;clearTimeout(timer);timer=setTimeout(enviar,350);status()};

/* ---------- receber mudanças dos outros aparelhos ---------- */
let renderPend=false;
function agendaRender(){
  const a=document.activeElement,editando=a&&a.closest&&a.closest('main')&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  if(editando){if(!renderPend){renderPend=true;a.addEventListener('blur',()=>{renderPend=false;setTimeout(()=>SB.render(),0)},{once:true})}return}
  SB.render();
}
function recebeColecao(c,arr){
  if(timer){clearTimeout(timer);enviar()}
  const m=mapa(arr),loc=mapa(SB.D[c]);let igual=m.size===loc.size;if(igual)for(const [k,v] of m)if(loc.get(k)!==v){igual=false;break}
  last[c]=m;if(igual)return;SB.D[c]=arr;SB.saveLocal();agendaRender();
}
function recebeConfig(d){
  if(!d)return;if(timer){clearTimeout(timer);enviar()}
  const j=js(d);last._cfg=j;if(js(cfgDoc(SB.D))===j)return;
  Object.assign(SB.D,d);SB.migra(SB.D);SB.saveLocal();agendaRender();
}
function ouvir(){
  parar();
  for(const c of COLS)subs.push(onSnapshot(collection(db,c),{includeMetadataChanges:true},s=>{if(!s.metadata.hasPendingWrites)recebeColecao(c,s.docs.map(d=>d.data()));status()},erro));
  subs.push(onSnapshot(doc(db,'config','geral'),s=>{if(!s.metadata.hasPendingWrites&&s.exists())recebeConfig(s.data())},erro));
  subs.push(onSnapshot(collection(db,'formRespostas'),s=>{if(!s.size)return;
    const feitos=SB.formsPendentes(s.docs.map(d=>({id:d.id,...d.data()})));apagarRespostas(feitos)},erro));
}
const parar=()=>{subs.forEach(u=>u());subs=[]};
const apagarRespostas=ids=>(ids||[]).forEach(id=>id&&deleteDoc(doc(db,'formRespostas',id)).catch(()=>{}));
window.SB_onFormsAplicados=apagarRespostas;
function erro(e){console.error(e);if(e.code==='permission-denied')semAcesso()}

/* ---------- carregar, primeiro acesso ---------- */
async function iniciar(){
  pronto=false;status();
  let cf,cs;
  try{[cf,...cs]=await Promise.all([getDoc(doc(db,'config','geral')),...COLS.map(c=>getDocs(collection(db,c)))])}
  catch(e){if(e.code==='permission-denied')return semAcesso();
    return tela(`<h2>Sem conexão</h2><p>Na primeira vez, o app precisa de internet para buscar os dados da Sweet Bunny.</p><button class="btn" id="lgtenta">Tentar de novo</button>`,()=>$('#lgtenta').onclick=iniciar)}
  if(!cf.exists()&&cs.every(s=>s.empty)){
    if(cf.metadata.fromCache||!navigator.onLine)return tela(`<h2>Sem conexão</h2><p>Conecte-se à internet para carregar os dados da Sweet Bunny pela primeira vez neste aparelho.</p><button class="btn" id="lgtenta">Tentar de novo</button>`,()=>$('#lgtenta').onclick=iniciar);
    return primeiroAcesso()}
  const base=SB.vazio();if(cf.exists())Object.assign(base,cf.data());COLS.forEach((c,i)=>base[c]=cs[i].docs.map(d=>d.data()));
  SB.D=SB.migra(base);last=snap(SB.D);if(!cf.exists())last._cfg='';
  pronto=true;SB.saveLocal();fechar();SB.render();ouvir();if(!cf.exists())enviar();status();
}
function comecar(D){SB.D=SB.migra(D);last=snapVazio();pronto=true;SB.saveLocal();fechar();SB.render();enviar();ouvir();status()}
function primeiroAcesso(){
  tela(`<h2>Bem-vindos!</h2><p>O banco de dados da Sweet Bunny ainda está vazio. Como querem começar?</p>
   <label class="btn" style="justify-content:center">Restaurar backup do app antigo<input type="file" id="lgbk" accept=".json,application/json" class="vh"></label>
   <button class="btn ghost" id="lgzero">Começar do zero</button><p class="lgmsg" id="lgmsg"></p>
   <p class="lgnote">O backup é o arquivo baixado em Ajustes → Backup → Baixar backup, na versão de teste dentro do Claude.</p>`,()=>{
    $('#lgzero').onclick=()=>comecar(SB.vazio());
    $('#lgbk').onchange=e=>{const f=e.target.files[0];if(!f)return;f.text().then(t=>{try{const d=JSON.parse(t);if(!d.insumos||!d.receitas||!d.cfg||!d.medidas)throw 0;comecar(d);SB.toast('Backup restaurado e enviado para a nuvem')}
      catch(_){$('#lgmsg').textContent='Esse arquivo não é um backup do Sweet Bunny.'}})}});
}
function semAcesso(){
  parar();pronto=false;
  tela(`<h2>Sem acesso</h2><p>A conta <b>${esc(usuario&&usuario.email)}</b> não tem permissão para ver os dados da Sweet Bunny.</p><p class="lgnote">Peça para incluírem este e-mail nas regras do Firebase, ou entre com outra conta.</p>
   <button class="btn" id="lgout">Entrar com outra conta</button>`,()=>$('#lgout').onclick=sair);
}

/* ---------- login ---------- */
function tela(html,depois){ov.hidden=false;box.innerHTML=`<img src="${$('.brand img').src}" alt="Sweet Bunny" class="lglogo">`+html;depois&&depois()}
const fechar=()=>{ov.hidden=true};
function telaLogin(msg){
  tela(`<h2>Gestão da doceria</h2><p>Entre com a sua conta Google para ver e lançar os dados da Sweet Bunny.</p>
   <button class="btn lggoogle" id="lgin"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Entrar com Google</button>
   <p class="lgmsg" id="lgmsg">${esc(msg||'')}</p>`,()=>$('#lgin').onclick=entrar);
}
async function entrar(){
  const m=$('#lgmsg');m.textContent='';
  try{await signInWithPopup(auth,provider)}
  catch(e){if(['auth/popup-blocked','auth/operation-not-supported-in-this-environment','auth/cancelled-popup-request'].includes(e.code))return signInWithRedirect(auth,provider);
    if(e.code==='auth/popup-closed-by-user')return;
    if(e.code==='auth/unauthorized-domain')m.textContent='Este endereço ainda não foi autorizado no Firebase (Authentication → Configurações → Domínios autorizados).';
    else if(e.code==='auth/network-request-failed')m.textContent='Sem internet. Conecte-se para entrar.';
    else m.textContent='Não foi possível entrar ('+(e.code||'erro')+').'}
}
async function sair(){parar();pronto=false;last=null;try{localStorage.removeItem(SB.KEY)}catch(e){}await signOut(auth);SB.D=SB.vazio();SB.migra(SB.D);SB.render()}
window.SB_conta=()=>usuario?`<div class="card"><h3>Conta e sincronização</h3><p class="lead" style="margin:8px 0 12px">Conectado como <b>${esc(usuario.email)}</b>. O que vocês lançam aparece nos aparelhos dos dois; sem internet, fica salvo no aparelho e sincroniza depois.</p>
  <button class="btn ghost" data-act="sbsair">Sair desta conta</button></div>`:'';
document.addEventListener('click',e=>{if(e.target.closest('[data-act="sbsair"]'))sair();if(e.target.closest('[data-act="sbsairh"]'))confirmaSair()});
function confirmaSair(){if(!usuario)return;
  tela(`<h2>Sair da conta?</h2><p>Você está conectado como <b>${esc(usuario.email)}</b>. Os dados continuam salvos na nuvem; para voltar, é só entrar de novo com a conta Google.</p>
   <button class="btn danger" id="lgconf">Sair</button><button class="btn ghost" id="lgcanc">Cancelar</button>`,()=>{$('#lgconf').onclick=sair;$('#lgcanc').onclick=fechar;$('#lgcanc').focus()});
}

getRedirectResult(auth).catch(e=>telaLogin(e.code==='auth/unauthorized-domain'?'Este endereço ainda não foi autorizado no Firebase.':''));
onAuthStateChanged(auth,u=>{usuario=u;status();if(!u){parar();pronto=false;telaLogin();return}iniciar()});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
