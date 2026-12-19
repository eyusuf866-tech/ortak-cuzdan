import { initializeApp } from './lib/firebase-app.js';
import { getAuth, setPersistence, browserLocalPersistence, indexedDBLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from './lib/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, setDoc, deleteDoc, onSnapshot } from './lib/firebase-firestore.js';
import { firebaseConfig } from './config.js';


const CATS=['Market','Fatura','Kira','Ulaşım','Yemek','Sağlık','Giyim','Ev','Çocuk','Eğlence','Diğer'];
const COL=['#e4002b','var(--b)','#7a7a7a','#b0b0b0'];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>{const r=Math.round(n*100)/100,f=r%1?2:0;return '₺'+r.toLocaleString('tr-TR',{minimumFractionDigits:f,maximumFractionDigits:f})};
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
const MONTHS=['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const parseAmt=s=>{s=String(s).trim().replace(/\s|₺/g,'');if(/,\d{1,2}$/.test(s))s=s.replace(/\./g,'').replace(',','.');else s=s.replace(/,/g,'');const n=parseFloat(s);return isFinite(n)&&n>0?n:null};
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));

const opts=CATS.map(c=>`<option>${c}</option>`).join('');
$('a-cat').innerHTML=opts;$('e-cat').innerHTML=opts;
$('a-date').value=today();

let db=null,user=null,me=null,exps=[],items=[],people={},profiles={},editing=null,undoFn=null,tt=null;
const now=new Date();let ym={y:now.getFullYear(),m:now.getMonth()};

const status=t=>{$('status').textContent=t||''};
window.__render=()=>render();

function nameOf(id){if(!id)return 'Biri';if(people[id]?.name)return people[id].name;if(profiles[id])return profiles[id];return id===me?'Ben':'Eşim'}
function order(){const ids=new Set(exps.map(e=>e.by).concat(Object.keys(people)));if(me)ids.add(me);return [...ids].filter(Boolean).sort((a,b)=>a===me?-1:b===me?1:a<b?-1:1)}
function colorOf(id){const o=order();const i=o.indexOf(id);return COL[i<0?3:Math.min(i,3)]}

function resolveNames(){}

function monthExps(){const p=ym.y+'-'+pad(ym.m+1);return exps.filter(e=>(e.date||'').startsWith(p))}

function toast(msg,fn){$('tmsg').textContent=msg;undoFn=fn;$('toast').hidden=false;$('tundo').hidden=!fn;clearTimeout(tt);tt=setTimeout(()=>{$('toast').hidden=true;undoFn=null},5000)}
$('tundo').onclick=()=>{const f=undoFn;$('toast').hidden=true;undoFn=null;f&&f()};

function render(){
  const lab=MONTHS[ym.m]+' '+ym.y;$('mlabel').textContent=lab;$('mlabel2').textContent=lab;
  const list=monthExps().sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.at||0)-(a.at||0));
  const tot=list.reduce((s,e)=>s+e.amount,0);
  $('tot').textContent=fmt(tot);$('cnt').textContent=list.length;
  const o=order();const per={};o.forEach(id=>per[id]=0);list.forEach(e=>per[e.by]=(per[e.by]||0)+e.amount);
  $('split').innerHTML=tot?o.filter(id=>per[id]).map(id=>`<i style="width:${per[id]/tot*100}%;background:${colorOf(id)}"></i>`).join(''):'';
  $('legend').innerHTML=o.map(id=>`<span><span class="dot" style="background:${colorOf(id)}"></span>${esc(nameOf(id))} ${fmt(per[id]||0)}</span>`).join('');
  if(!list.length){$('elist').innerHTML=`<li class="empty">${db?'Bu ay henüz harcama yok. İlkini yukarıdan ekleyin.':'Veriler yükleniyor…'}</li>`}
  else{let h='',last='';const dayTot={};list.forEach(e=>dayTot[e.date]=(dayTot[e.date]||0)+e.amount);
    for(const e of list){if(e.date!==last){last=e.date;const d=new Date(e.date+'T12:00');h+=`<li class="day"><span>${d.toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long'})}</span><span>${fmt(dayTot[e.date])}</span></li>`}
      h+=`<li><button class="ex" data-id="${esc(e.id)}"><span class="bar" style="background:${colorOf(e.by)}"></span><span><div class="t">${esc(e.note||e.cat)}</div><div class="s">${esc(e.cat)} · ${esc(nameOf(e.by))}${e.shared===false?' · kişisel':''}</div></span><span class="a">${fmt(e.amount)}</span></button></li>`}
    $('elist').innerHTML=h}
  // list
  const todo=items.filter(i=>!i.done).sort((a,b)=>(a.at||0)-(b.at||0)),done=items.filter(i=>i.done).sort((a,b)=>(b.doneAt||0)-(a.doneAt||0));
  const li=i=>`<li class="it${i.done?' done':''}"><label><input type="checkbox" data-t="${esc(i.id)}"${i.done?' checked':''}><span><div class="nm">${esc(i.name)}</div><div class="q">${esc([i.qty,(i.done?'alan: '+nameOf(i.doneBy):'ekleyen: '+nameOf(i.by))].filter(Boolean).join(' · '))}</div></span></label><button class="del" data-d="${esc(i.id)}" aria-label="Sil">✕</button></li>`;
  $('todo').innerHTML=todo.length?todo.map(li).join(''):`<li class="empty">${db?'Liste boş.':'Yükleniyor…'}</li>`;
  $('done').innerHTML=done.map(li).join('');
  $('h-todo').textContent='Alınacaklar'+(todo.length?' ('+todo.length+')':'');
  $('h-done').textContent='Alındı'+(done.length?' ('+done.length+')':'');
  $('clear').hidden=!done.length;
  // summary
  const cat={};list.forEach(e=>cat[e.cat]=(cat[e.cat]||0)+e.amount);
  const cs=Object.entries(cat).sort((a,b)=>b[1]-a[1]);const mx=cs[0]?.[1]||1;
  $('cats').innerHTML=cs.length?cs.map(([c,v])=>`<li><span>${esc(c)}</span><span class="track"><i style="width:${v/mx*100}%"></i></span><b>${fmt(v)}</b></li>`).join(''):'<li class="empty" style="display:block">Bu ay veri yok.</li>';
  const pm=Math.max(1,...o.map(id=>per[id]||0));
  $('people').innerHTML=o.map(id=>`<li><span>${esc(nameOf(id))}</span><span class="track"><i style="width:${(per[id]||0)/pm*100}%;background:${colorOf(id)}"></i></span><b>${fmt(per[id]||0)}</b></li>`).join('');
  // debt: shared expenses split equally between two people
  const sh=list.filter(e=>e.shared!==false);const two=o.slice(0,2);
  if(two.length<2){$('debt').innerHTML=`Ortak harcamalar ${fmt(sh.reduce((s,e)=>s+e.amount,0))}<small>Eşiniz ilk harcamasını girince kimin kime ne kadar borçlu olduğu burada görünür.</small>`}
  else{const p={};two.forEach(id=>p[id]=0);sh.forEach(e=>{if(e.by in p)p[e.by]+=e.amount});const st=p[two[0]]+p[two[1]],half=st/2,d=p[two[0]]-half;
    $('debt').innerHTML=Math.abs(d)<0.5?`Bu ay ödeşmiş durumdasınız<small>Ortak harcamalar ${fmt(st)}, yarı yarıya bölündü.</small>`
      :`${esc(nameOf(d>0?two[1]:two[0]))}, ${esc(nameOf(d>0?two[0]:two[1]))} için ${fmt(Math.abs(d))} borçlu<small>Ortak harcamalar ${fmt(st)}, yarı yarıya bölündü. “Kişisel” işaretlenenler hesaba katılmaz.</small>`}
  const mine=people[me]?.name||'';if(document.activeElement!==$('my-name')&&!$('my-name').dataset.touched)$('my-name').value=mine;
}

function shift(n){ym.m+=n;if(ym.m<0){ym.m=11;ym.y--}if(ym.m>11){ym.m=0;ym.y++}render()}
$('prev').onclick=$('prev2').onclick=()=>shift(-1);$('next').onclick=$('next2').onclick=()=>shift(1);

// nav
function show(v){document.querySelectorAll('nav button').forEach(b=>{if(b.dataset.v===v)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  ['exp','list','sum'].forEach(k=>$('v-'+k).hidden=k!==v);if(location.hash.slice(1)!==v)history.replaceState(null,'','#'+v);scrollTo(0,0)}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.v));
addEventListener('hashchange',()=>{const h=location.hash.slice(1);if(['exp','list','sum'].includes(h))show(h)});
{const h=location.hash.slice(1);if(['list','sum'].includes(h))show(h)}

const need=()=>{if(!db){toast('Önce giriş yapın.');return false}return true};
const fail=e=>{console.error(e);toast(e?.code==='permission-denied'?'Bu hesabın erişim izni yok.':'Kaydedilemedi.')};

// add expense
$('fadd').onsubmit=async ev=>{ev.preventDefault();if(!need())return;const amount=parseAmt($('a-amt').value);if(!amount){$('a-amt').focus();toast('Geçerli bir tutar girin.');return}
  const id=uid();const rec={amount,cat:$('a-cat').value,note:$('a-note').value.trim(),date:$('a-date').value||today(),shared:$('a-shared').checked,by:me,at:Date.now()};
  try{await db.doc('expenses/'+id).set(rec);$('a-amt').value='';$('a-note').value='';const [y,m]=rec.date.split('-').map(Number);ym={y,m:m-1};render();toast(fmt(amount)+' eklendi',()=>db.doc('expenses/'+id).delete().catch(fail))}catch(e){fail(e)}};

// edit
$('elist').onclick=ev=>{const b=ev.target.closest('.ex');if(!b)return;const e=exps.find(x=>x.id===b.dataset.id);if(!e)return;editing=e;
  $('e-amt').value=String(e.amount).replace('.',',');$('e-cat').value=e.cat;$('e-note').value=e.note||'';$('e-date').value=e.date;$('e-shared').checked=e.shared!==false;$('sheet').hidden=false};
const close=()=>{$('sheet').hidden=true;editing=null};
$('e-cancel').onclick=close;$('sheet').onclick=ev=>{if(ev.target===$('sheet'))close()};
addEventListener('keydown',ev=>{if(ev.key==='Escape'&&!$('sheet').hidden)close()});
$('fedit').onsubmit=async ev=>{ev.preventDefault();if(!editing||!need())return;const amount=parseAmt($('e-amt').value);if(!amount){toast('Geçerli bir tutar girin.');return}
  const {id,...old}=editing;const rec={...old,amount,cat:$('e-cat').value,note:$('e-note').value.trim(),date:$('e-date').value||old.date,shared:$('e-shared').checked};close();
  try{await db.doc('expenses/'+id).set(rec);toast('Güncellendi',()=>db.doc('expenses/'+id).set(old).catch(fail))}catch(e){fail(e)}};
$('e-del').onclick=async()=>{if(!editing||!need())return;const {id,...old}=editing;close();
  try{await db.doc('expenses/'+id).delete();toast('Harcama silindi',()=>db.doc('expenses/'+id).set(old).catch(fail))}catch(e){fail(e)}};

// shopping list
$('fitem').onsubmit=async ev=>{ev.preventDefault();if(!need())return;const name=$('i-name').value.trim();if(!name)return;
  const rec={name,qty:$('i-qty').value.trim(),done:false,by:me,at:Date.now()};$('i-name').value='';$('i-qty').value='';$('i-name').focus();
  try{await db.doc('items/'+uid()).set(rec)}catch(e){fail(e)}};
document.addEventListener('change',async ev=>{const t=ev.target.dataset?.t;if(!t||!need())return;const i=items.find(x=>x.id===t);if(!i)return;const {id,...r}=i;
  try{await db.doc('items/'+id).set({...r,done:ev.target.checked,doneBy:ev.target.checked?me:null,doneAt:ev.target.checked?Date.now():null})}catch(e){fail(e)}});
document.addEventListener('click',async ev=>{const d=ev.target.closest('[data-d]')?.dataset.d;if(!d||!need())return;const i=items.find(x=>x.id===d);if(!i)return;const {id,...r}=i;
  try{await db.doc('items/'+id).delete();toast(i.name+' silindi',()=>db.doc('items/'+id).set(r).catch(fail))}catch(e){fail(e)}});
$('clear').onclick=async()=>{if(!need())return;const gone=items.filter(i=>i.done);try{await Promise.all(gone.map(i=>db.doc('items/'+i.id).delete()));toast(gone.length+' ürün temizlendi',()=>Promise.all(gone.map(({id,...r})=>db.doc('items/'+id).set(r))).catch(fail))}catch(e){fail(e)}};

// name
$('my-name').oninput=()=>{$('my-name').dataset.touched=1};
$('fname').onsubmit=async ev=>{ev.preventDefault();if(!need()||!me)return;const name=$('my-name').value.trim();try{await db.doc('people/'+me).set({name});delete $('my-name').dataset.touched;toast('Ad kaydedildi')}catch(e){fail(e)}};

render();

// ---- Firebase bağlantısı ----
const fbApp=initializeApp(firebaseConfig);
const auth=getAuth(fbApp);
// Oturum cihazda saklanır: "Çıkış yap"a basılana kadar açık kalır.
setPersistence(auth,indexedDBLocalPersistence).catch(()=>setPersistence(auth,browserLocalPersistence).catch(()=>{}));
let fs;
try{fs=initializeFirestore(fbApp,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})})}
catch(e){fs=initializeFirestore(fbApp,{})}
const shim={
  doc:p=>({set:v=>setDoc(doc(fs,p),v),delete:()=>deleteDoc(doc(fs,p))}),
  collection:c=>({onSnapshot:(f,err)=>onSnapshot(collection(fs,c),f,err)})
};
let unsubs=[];
const ERR={'auth/invalid-credential':'E-posta ya da şifre hatalı.','auth/wrong-password':'E-posta ya da şifre hatalı.','auth/user-not-found':'Bu e-postayla kayıtlı hesap yok.','auth/invalid-email':'E-posta adresi geçersiz.','auth/too-many-requests':'Çok fazla deneme yapıldı. Biraz sonra tekrar deneyin.','auth/network-request-failed':'İnternet bağlantısı yok.'};

onAuthStateChanged(auth,u=>{
  unsubs.forEach(f=>f());unsubs=[];
  if(!u){db=null;me=null;exps=[];items=[];people={};$('app').hidden=true;$('login').hidden=false;return}
  $('login').hidden=true;$('app').hidden=false;
  db=shim;me=u.uid;profiles[me]=(u.email||'').split('@')[0];
  $('acct').textContent='Giriş yapılan hesap: '+(u.email||'');
  const timer=setTimeout(()=>status('Bağlantı bekleniyor… İnternet yoksa kayıtlarınız bağlanınca gönderilir.'),10000);
  const denied=e=>{clearTimeout(timer);console.error(e);status(e?.code==='permission-denied'?'Bu hesabın verilere erişim izni yok. Firestore kurallarına e-posta adresinizi ekleyin.':'Veriler okunamadı.')};
  unsubs.push(onSnapshot(collection(fs,'expenses'),s=>{clearTimeout(timer);status('');exps=s.docs.map(d=>{const x=d.data();return{...x,id:d.id,amount:Number(x.amount)||0}});render()},denied));
  unsubs.push(onSnapshot(collection(fs,'items'),s=>{items=s.docs.map(d=>({...d.data(),id:d.id}));render()},denied));
  unsubs.push(onSnapshot(collection(fs,'people'),s=>{people={};s.docs.forEach(d=>people[d.id]=d.data());render();$('who').textContent=nameOf(me)},denied));
  $('who').textContent=nameOf(me);render();
});

$('flogin').onsubmit=async ev=>{ev.preventDefault();$('lerr').textContent='';$('l-go').disabled=true;
  try{await signInWithEmailAndPassword(auth,$('l-mail').value.trim(),$('l-pass').value);$('l-pass').value=''}
  catch(e){$('lerr').textContent=ERR[e.code]||'Giriş yapılamadı.'}
  finally{$('l-go').disabled=false}};
$('l-reset').onclick=async()=>{const m=$('l-mail').value.trim();if(!m){$('lerr').textContent='Önce e-posta adresinizi yazın.';$('l-mail').focus();return}
  try{await sendPasswordResetEmail(auth,m);$('lerr').textContent='Şifre yenileme bağlantısı e-postanıza gönderildi.'}catch(e){$('lerr').textContent=ERR[e.code]||'Gönderilemedi.'}};
$('logout').onclick=()=>signOut(auth);

if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
