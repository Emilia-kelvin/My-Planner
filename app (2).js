'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const clone=o=>JSON.parse(JSON.stringify(o));
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pd=s=>{const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)};
const addD=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const today=()=>iso(new Date());
const diff=(a,b)=>Math.round((pd(b)-pd(a))/864e5);
const MONTHS='January February March April May June July August September October November December'.split(' ');
const DAYS='Sun Mon Tue Wed Thu Fri Sat'.split(' ');
const nice=s=>pd(s).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

/* ---------- storage ---------- */
let S={},db=null,base='',assets=null,downloads=null,mode='loading';
const timers={},chain={},dirty=new Set(),urls={};
const src=id=>urls[id]||'/_blob/'+esc(id);
/* downloaded copy: photos live in this browser's IndexedDB */
let idbP;
const idb=()=>idbP=idbP||new Promise((ok,no)=>{const q=indexedDB.open('emilia-planner',1);q.onupgradeneeded=()=>q.result.createObjectStore('photos');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
async function store(modeName,f){const d=await idb();return new Promise((ok,no)=>{const t=d.transaction('photos',modeName),r=f(t.objectStore('photos'));t.oncomplete=()=>ok(r&&r.result);t.onerror=t.onabort=()=>no(t.error)})}
const localAssets={async upload(blob){const id='p'+uid();await store('readwrite',o=>o.put(blob,id));urls[id]=URL.createObjectURL(blob);return{id}},async delete(id){await store('readwrite',o=>o.delete(id))}};
async function localPhotos(){try{const keys=await store('readonly',o=>o.getAllKeys());for(const k of keys)urls[k]=URL.createObjectURL(await store('readonly',o=>o.get(k)));assets=localAssets}catch(e){}}
const toData=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});
function fromData(u){const[h,d]=u.split(','),bin=atob(d);return new Blob([Uint8Array.from(bin,c=>c.charCodeAt(0))],{type:h.slice(5).split(';')[0]})}
async function backup(){
 const data={...S};
 if(mode==='local'){const ph={};for(const k of await store('readonly',o=>o.getAllKeys()).catch(()=>[]))ph[k]=await toData(await store('readonly',o=>o.get(k)));data._photos=ph}
 const json=JSON.stringify(data),filename='emilia-planner-backup.json';
 if(downloads){downloads.save({filename,data:json}).catch(()=>toast('Download cancelled.'));return}
 if(mode!=='local'){toast('Download is not available here.');return}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));a.download=filename;a.click();
}
async function restore(file){
 if(mode==='readonly'){toast('Reload first: your planner is not connected.');return}
 try{const data=JSON.parse(await file.text()),ph=data._photos||{};delete data._photos;
  if(mode==='local')for(const[k,u]of Object.entries(ph)){const b=fromData(u);await store('readwrite',o=>o.put(b,k));urls[k]=URL.createObjectURL(b)}
  Object.entries(data).forEach(([k,v])=>{if(/^[\w-]+$/.test(k))set(k,v)});
  render();toast('Backup restored 💗');
 }catch(e){toast('That file is not a planner backup.')}
}
const get=(k,def)=>S[k]!==undefined?S[k]:clone(def);
function set(k,v){S[k]=v;if(mode==='readonly'){toast('Not saved: your planner could not connect. Reload the page.');return}
 dirty.add(k);clearTimeout(timers[k]);timers[k]=setTimeout(()=>flush(k),500)}
function flush(k){clearTimeout(timers[k]);if(!dirty.has(k))return;dirty.delete(k);
 if(mode==='local'){try{localStorage.setItem('ek-'+k,JSON.stringify(S[k]))}catch(e){toast('This browser could not save.')}return}
 const j=JSON.stringify(S[k]);
 chain[k]=(chain[k]||Promise.resolve()).then(()=>db.doc(base+'/'+k).set({j})).catch(e=>{dirty.add(k);toast('Could not save that change. Check your connection, then edit it again.')})}
addEventListener('pagehide',()=>[...dirty].forEach(flush));
addEventListener('visibilitychange',()=>{if(document.hidden)[...dirty].forEach(flush)});
function localLoad(){try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith('ek-'))S[k.slice(3)]=JSON.parse(localStorage.getItem(k))}}catch(e){}}
async function boot(){
 let started=false;const start=m=>{if(started)return;started=true;mode=m;if(m==='local')localLoad();render()};
 const slow=setTimeout(()=>start('readonly'),20000);
 try{
  if(!window.claude){clearTimeout(slow);await localPhotos();return start('local')}
  const[d,u,a,dl]=await Promise.all(['db','user','assets','downloads'].map(n=>window.claude.use(n)));
  assets=a;downloads=dl;
  if(!d||!u){clearTimeout(slow);return start('local')}
  db=d;base='data/users/'+await u.id();
  db.collection(base).onSnapshot(snap=>{
   if(snap.metadata&&snap.metadata.fromCache&&!snap.docs.length)return;
   let changed=false;
   snap.docs.forEach(doc=>{const k=doc.id;if(dirty.has(k))return;try{const v=JSON.parse(doc.data().j);if(JSON.stringify(v)!==JSON.stringify(S[k])){S[k]=v;changed=true}}catch(e){}});
   clearTimeout(slow);
   if(!started||mode==='readonly'){started=true;mode='db';render()}
   else if(changed&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))render();
  },()=>{clearTimeout(slow);start('readonly')});
  /* an empty planner may only answer from cache */
  setTimeout(()=>{if(!started){db.collection(base).get().then(()=>{clearTimeout(slow);start('db')},()=>start('readonly'))}},4000);
 }catch(e){clearTimeout(slow);start('readonly')}
}

/* ---------- defaults ---------- */
const items=a=>a.map((t,i)=>({id:'s'+i,t,d:false}));
const rows=(keys,a)=>a.map((r,i)=>{const o={id:'s'+i};keys.forEach((k,j)=>o[k]=r[j]??'');return o});
const B=(id,type,title,x)=>Object.assign({id,type,title},x||{});
const chk=(id,title,a)=>B(id,'check',title,{seed:items(a||[])});
const tbl=(id,title,cols,x)=>B(id,'table',title,Object.assign({cols},x||{}));
const note=(id,title,ph)=>B(id,'note',title,{ph});
const gal=(id,title)=>B(id,'gallery',title);
const goals=(id,title,a)=>B(id,'goals',title,{seed:(a||[]).map((t,i)=>({id:'s'+i,t,p:0}))});
const W=(id,w,title,x)=>B(id,'widget',title,Object.assign({w},x||{}));
const T=(id,name,blocks)=>({id,name,blocks});
const F=(id,name,group,tex,icon,tabs,big)=>({id,name,group,tex,icon,tabs,big:!!big});
const STATUS='Status:Idea|To do|In progress|Submitted|Follow up|Done';
function company(p,name,extra){return T(p,name,[...(extra||[]),
 goals(p+'-goals','Goals'),
 tbl(p+'-track','Tracker and deadlines',['Task','Deadline:date',STATUS,'Notes'],{wide:1,chart:'count'}),
 tbl(p+'-apps','Applications and follow ups',['Who / what','Sent:date','Follow up:date',STATUS],{wide:1}),
 note(p+'-better','What to do better'),note(p+'-fix','What to correct'),gal(p+'-gal','Moodboard and brand photos')])}
function person(p,name){return T(p,name,[tbl(p+'-people',name+': my people',['Name','Birthday:date','Last connected:date','How to show love'],{wide:1}),chk(p+'-ideas','Things to do together'),note(p+'-notes','Prayers and notes'),gal(p+'-gal','Our memories')])}

const DEF=[
F('trips','My Travels','Lifestyle','zebra','✈️',[T('a','Travel',[
 chk('tr-pack','Packing list',['Passport / ID','Chargers','Toiletries','Outfits','Medication']),
 tbl('tr-plan','Itinerary planner',['Day:date','Time','Plan','Booking ref'],{wide:1}),
 gal('tr-gal','Travel dreams and memories')])],1),
F('projects','My Projects','Career & business','pinkleo','🚀',[T('a','Projects',[
 tbl('pj-list','Projects',['Project','Deadline:date',STATUS,'Next step'],{wide:1,chart:'count',seed:[['Liora Africa launch','2027-01-06','In progress'],['Media company','','To do'],['Second company','','Idea']]}),
 goals('pj-prog','Progress',['Liora Africa launch','Media company','Second company'])])],1),
F('challenges','My Challenges','Lifestyle','croc','🏆',[T('a','Challenges',[])],1),

F('goals','Goals','Faith & growth','rose','🎯',[T('a','My goals',[
 goals('sp-goals','🕊️ Spiritual goals'),goals('gl-fin','💶 Financial goals'),goals('gl-looks','💅🏾 Looks goals'),goals('gl-health','💪🏾 Health goals'),
 goals('md-goals','🎓 Medicine and masters goals'),goals('gl-de','🇩🇪 German goals'),goals('cr-goals','💼 Career goals'),goals('media-goals','🎬 Media company goals'),
 goals('co2-goals','🏢 Second company goals'),goals('ngo-goals','🤝🏾 Liora Initiative goals'),goals('gl-love','💞 Relationship goals'),goals('pd-skill','🌱 Personal growth goals'),goals('gl-travel','✈️ Travel goals')])]),

F('spirit','Spiritual Growth','Faith & growth','deer','🕊️',[
 T('theme','Monthly themes',[W('sp-theme','themes','My theme for the month')]),
 T('med','Meditation',[W('sp-medit','meditate','Be still'),
  tbl('sp-medj','Meditation journal',['Date:date','Scripture','What stood out','How I will live it:long'],{wide:1})]),
 T('a','Devotion',[W('sp-bible','bible','1-year Bible plan'),
  tbl('sp-dev','Morning devotion (5:00 to 6:00 am)',['Date:date','Scripture','What God is saying','My prayer'],{wide:1}),
  tbl('sp-serm','Sermons',['Date:date','Title','Preacher','Key lesson','Done:check'],{wide:1}),
  chk('sp-sched','My daily walk with God',['5:00 wake and pray','5:00 to 6:00 devotion','Bible plan reading','Sermon during the day','Night thanksgiving'])]),
 T('b','Goals and character',[goals('sp-goals','Spiritual goals'),
  tbl('sp-char','Character I am growing',['Trait','Scripture','How I practised it','Where to grow'],{wide:1,seed:[['Patience'],['Love'],['Self-control'],['Humility'],['Slow to speak','James 1:19']]}),
  tbl('sp-pray','Prayer list',['Prayer','Since:date','Answered:check','Testimony'],{wide:1})]),

 T('svc','Service: Media team',[
  chk('sv-duty','Serving diligently',['Pray before I serve','Check the content calendar','Arrive on time','Deliver content by the agreed day','Confirm every post went out']),
  tbl('sv-media','Church media content calendar',['Content','Platform','Post date:date','Status:Idea|Designing|Scheduled|Posted','Notes'],{wide:1,chart:'count'}),
  gal('sv-gal','Church media photos and ideas')]),
 T('oew','One Equipped Woman',[
  chk('sv-oew','Showing up excellently',['Choose the photos','Edit the photos','Write the caption','Post on time','Reply to comments']),
  tbl('sv-oewt','Posting tracker',['What to post','Post date:date','Status:Planned|Ready|Posted','Notes'],{wide:1,chart:'count'}),gal('sv-oewg','Pictures to post')]),
 T('noo','Noohra',[
  chk('sv-noo','Showing up excellently',['Choose the photos','Edit the photos','Write the caption','Post on time','Reply to comments']),
  tbl('sv-noot','Posting tracker',['What to post','Post date:date','Status:Planned|Ready|Posted','Notes'],{wide:1,chart:'count'}),gal('sv-noog','Pictures to post')]),
 T('c','Christian books',[tbl('sp-books','Reading shelf',['Title','Author','Status:To read|Reading|Finished','What I learnt'],{wide:1}),gal('sp-gal','Covers and verses')])]),

F('health','Health & Fitness','Wellness','dalm','💪🏾',[
 T('a','Fitness',[note('hf-goal','My goal','Goal: 60 kg for now, fit and snatched.'),
  tbl('hf-weight','Weight log (goal 60 kg)',['Date:date','Weight kg:number'],{chart:'line'}),
  tbl('hf-ex','Exercise at least once a day',['Date:date','What I did','Minutes:number','Enjoyed it?:Loved it|It was ok|Not for me'],{wide:1}),
  chk('hf-try','Beginner moves to try and find your favourite',['Dance to 3 songs','Brisk walk','Tennis','Beginner Pilates','Glute bridges','Bodyweight squats','Wall push-ups','Gentle stretching']),
  tbl('hf-wood','Wood therapy sessions',['Date:date','Area','Where / who','How I felt'],{wide:1})]),
 T('b','Food',[W('hf-kcal','kcal','Calories today'),
  tbl('hf-meal','Weekly meal plan',['Day','Breakfast','Lunch','Dinner','Snacks'],{wide:1,seed:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(d=>[d])}),
  chk('hf-shop','Grocery list')])]),

F('edu','Education','Education','quilt','🎓',[
 T('med','Medicine',[tbl('md-sched','Study schedule',['Day','Time','Topic','Resource','Done:check'],{wide:1,seed:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map(d=>[d])}),
  tbl('md-weak','Weak areas',['Subject / topic','Confidence:Low|Getting there|Strong','Plan','Revisit:date'],{wide:1}),
  tbl('md-score','Score tracker (%)',['Date:date','Topic','Score %:number'],{wide:1,chart:'line'}),
  goals('md-goals','Study and masters goals',['Masters school preparation'])]),
 T('de','German',[W('de-level','level','A1 to C2'),W('de-streak','streak','Daily practice'),
  tbl('de-log','Practice log',['Date:date','Skill:Speaking|Listening|Reading|Writing|Grammar|Vocabulary','What I practised','Minutes:number'],{wide:1,chart:'count',cc:'Skill'}),
  tbl('de-voc','Vocabulary',['German','English','Example sentence','Known:check'],{wide:1}),
  note('de-notes','Grammar notes')])]),

F('growth','Personal Development','Faith & growth','tweed','🌱',[
 T('a','Skills',[goals('pd-skill','Skills I am building',['Public speaking','Being slow to speak','Writing more','Teaching better','Emotional intelligence','Empathy','Critical thinking']),
  tbl('pd-prac','Practice journal',['Date:date','Skill','What I tried','What to improve'],{wide:1})]),
 T('b','My library',[W('pd-lib','library','Two books a month'),tbl('pd-all','All my books',['Title','Author','Status:To read|Reading|Finished','Notes'],{wide:1})]),
 T('c','Courses',[tbl('pd-course','Courses to take',['Course','Where','Start:date','Status:Wishlist|Enrolled|Done','Link'],{wide:1})])]),

F('beauty','Beauty & Self-care','Wellness','rose','💅🏾',[
 T('nails','Hair and nails',[W('bt-hncal','typecal','Hair and nails calendar',{etype:'Hair,Nails'}),
  tbl('bt-hnplan','Next appointments and refreshes',['What','Date:date','At:Home|Salon','Notes','Done:check'],{wide:1})]),
 T('home','Home treatments',[
  chk('bt-hhair','Hair at home',['Scalp oil massage','Wash and deep condition','Protective style refresh','Satin bonnet every night']),
  chk('bt-hnail','Nails at home',['Shape and file','Cuticle oil','Soak, buff and paint','Pedicure foot soak']),
  chk('bt-hface','Face at home',['Steam and cleanse','Gentle exfoliation','Hydrating mask','Lip scrub and balm']),
  chk('bt-hbody','Home hammam and body',['Warm steam shower','Black soap cleanse','Kessa glove scrub (gently)','Body oil or butter','Wood therapy massage (gently)']),
  tbl('bt-hplan','My home treatment week',['Day','Treatment','Done:check'],{wide:1,seed:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(d=>[d])})]),
 T('a','Beauty calendar',[W('bt-cal','typecal','Hair, nails and beauty calendar',{etype:'Beauty'}),
  tbl('bt-hair','Hair diary',['Date:date','Style / treatment','Salon','Cost €:number','Next:date'],{wide:1}),
  tbl('bt-nail','Nail diary',['Date:date','Design','Salon','Cost €:number','Next:date'],{wide:1}),gal('bt-look','Looks, hair and nail inspo')]),
 T('b','Skin and body',[chk('bt-am','Morning skincare',['Cleanser','Serum','Moisturiser','Sunscreen']),chk('bt-pm','Night skincare',['Makeup off','Cleanser','Treatment','Moisturiser']),
  chk('bt-body','Body care',['Exfoliate','Body oil or butter','Hands and feet']),
  tbl('bt-hammam','Hammam baths',['Date:date','Place','Treatment','Notes'],{wide:1})]),
 T('c','Perfume and me time',[tbl('bt-perf','Perfume shelf',['Perfume','Notes','When I wear it','Have it:check'],{wide:1}),chk('bt-me','Me time ideas',['Candle bath','Solo café date','Face mask and a book','Flowers for myself'])])]),

F('love','Relationships','My life','leopard','💞',[person('fam','Family'),person('fri','Friends'),person('emp','Employees'),person('par','Partner')]),

F('photos','Picture Calendar','My life','gingham','📷',[T('a','Memories',[W('pc','photocal','Monthly photo tracker')])]),

F('content','Content Studio','Career & business','black','🎬',[
 T('a','Analytics',[tbl('ct-an','Instagram and TikTok analytics',['Date:date','Platform:Instagram|TikTok','Followers:number','Views:number','Likes:number'],{wide:1,chart:'line',y:'Followers'})]),
 T('b','Ideas',[tbl('ct-ideas','Content ideas',['Idea / hook','Platform:Instagram|TikTok|Both','Post date:date','Status:Idea|Filmed|Edited|Posted'],{wide:1,chart:'count'}),gal('ct-gal','Inspo board')]),
 T('c','Brands',[tbl('ct-brand','Brands I have pitched',['Brand','Pitched:date','Follow up:date','Status:Pitched|Replied|Agreed|Declined|Paid','Fee €:number'],{wide:1,chart:'count'}),
  chk('ct-collab','Collab checklist',['Brief received','Fee agreed in writing','Contract signed','Content filmed','Draft approved','Posted with ad disclosure','Invoice sent','Payment received'])])]),

F('wellness','Wellness','Wellness','sage','🌸',[
 T('a','Routines',[chk('we-am','Morning routine',['Wake up 5:00','Devotion 5:00 to 6:00','Drink water','Move my body','Skincare']),
  chk('we-pm','Night routine',['Plan tomorrow','Skincare and body care','Gratitude','Phone away','Sleep 10:30 to 11:00']),
  tbl('we-week','Weekly pampering routine',['Day','Pamper ritual','Done:check'],{wide:1,seed:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(d=>[d])})]),
 T('b','Trackers',[W('we-hab','habits','Habits this week'),
  tbl('we-sleep','Sleep',['Date:date','Asleep at','Woke at','Hours:number','How I slept:Great|Ok|Poor'],{wide:1,chart:'line',y:'Hours'}),
  tbl('we-move','Movement',['Date:date','Movement','Minutes:number'],{wide:1,chart:'line'})]),
 T('c','Journal',[tbl('we-jour','My journal',['Date:date','Title','Dear diary:long'],{wide:1})])]),

F('money','Finance','Finances','fawn','💶',[T('a','Money',[W('fi-over','money','Money overview'),
 tbl('fi-tx','Income and expenses',['Date:date','What','Category:Rent|Groceries|Shopping|Transport|Beauty|Health|Fun|Giving|Business|Salary|Other','Type:Expense|Income|Savings','Amount €:number'],{wide:1}),
 tbl('fi-bud','Monthly budget',['Category:Rent|Groceries|Shopping|Transport|Beauty|Health|Fun|Giving|Business|Other','Budget €:number'],{}),
 tbl('fi-bill','Bills and subscriptions',['Bill','Due:date','Amount €:number','Paid:check'],{wide:1}),
 W('fi-save','savings','Savings goals')])]),

F('career','Career & Business','Career & business','croco2','💼',[
 T('car','Career',[goals('cr-goals','Career goals'),
  tbl('cr-apps','Applications to send',['Role / programme','Where','Deadline:date',STATUS,'Notes'],{wide:1,chart:'count'}),
  tbl('cr-people','People to speak with',['Name','About what','When:date','Done:check'],{wide:1}),
  note('cr-imp','How I will improve my career')]),
 company('media','Media company',[note('media-about','The vision','My first company. What will it make, and for whom?')]),
 company('co2','Second company'),
 company('ngo','Liora Initiative (NGO)',[W('ngo-count','countdown','Liora Africa launch',{fixed:['Liora Africa','2027-01-06']}),
  chk('ngo-launch','Launch checklist',['Confirm venue or platform','Final programme','Invite guests and partners','Announcement posts','Photos and media plan','Thank-you notes'])])]),

F('hobby','Hobbies & Outings','Lifestyle','coral','🎨',[T('a','Fun',[
 chk('hb-list','Hobbies to try and enjoy',['Drawing','Painting','Pottery','Dancing','Content creation','Tennis','Reading','Travelling']),
 W('hb-cal','typecal','Outing calendar (aim for 2 to 3 a month)',{etype:'Outing'}),
 tbl('hb-month','Hobby of the month',['Month','Hobby','Where to go','Done:check'],{wide:1,seed:MONTHS.map(m=>[m])}),
 chk('hb-fun','Fun things to do',['Museum visit','Picnic','Dance class','Pottery workshop','Café and sketchbook','Farmers market']),gal('hb-gal','What I made and where I went')])]),

F('wardrobe','Dream Wardrobe','Lifestyle','pink','👗',[T('a','Style',[
 W('wd-pal','palette','Warm-tone palettes'),W('wd-fit','outfits','Outfit ideas'),gal('wd-mood','Wardrobe mood board'),
 tbl('wd-need','Pieces to find',['Piece','Colour','Price €:number','Got it:check'],{wide:1})])]),

F('vision','Vision Board','My life','black','🌟',[T('a','2027',[gal('vb-gal','My 2027 vision'),note('vb-word','My word for the year'),goals('vb-goals','Big goals',['Reach 60 kg','German C2 journey','Launch Liora Africa','Start the media company','Visit Paris','Visit Switzerland','Visit Rome'])])]),

F('wish','Wish List & Letter','My life','heart','💌',[T('a','Wishes',[tbl('ws-list','Wish list',['Wish','Price €:number','Link','Got it:check'],{wide:1}),B('ws-letter','note','Letter to my future self',{ph:'Dear future Emilia…',tall:1,wide:1}),gal('ws-gal','Wish photos')])])
];

const DAILY=items(['Morning devotion (5 to 6 am)','Bible plan reading','Listen to a sermon','Exercise','German practice','Medical study','Skincare','In bed by 10:30 to 11 pm']);
const AFFS=['I am fearfully and wonderfully made.','I move with grace, wisdom and courage.','God is ordering my steps this year.','I am becoming a woman of excellent character.','I am disciplined, soft and strong.','My work will bless many people.','I am slow to speak and quick to listen.','I take good care of the body I live in.','I am learning, and every day counts.','What God has begun in me, He will complete.'];
const TYPES={Faith:'#8e5aa8',Health:'#4f7a4a',Study:'#3f5f80',Work:'#7a2340',Meeting:'#3a2a30',Beauty:'#c0567e',Hair:'#9a5b3c',Nails:'#d9467c',Outing:'#b0702a',Travel:'#2f7a78',Other:'#8a6d5c'};
const EV=(title,date,start,end,type,repeat)=>({id:'e'+title.replace(/\W/g,''),title,date,start,end,type,repeat});
const EVENTS=[EV('Wake up','2027-01-01','05:00','','Health','daily'),EV('Devotion','2027-01-01','05:00','06:00','Faith','daily'),EV('Sermon','2027-01-01','','','Faith','daily'),EV('Exercise','2027-01-01','','','Health','daily'),EV('Sleep','2027-01-01','22:30','23:00','Health','daily'),EV('Liora Africa launch 🎉','2027-01-06','','','Work','none')];

const THEMES={'Blush pink':['#a8446a','#a8446a','#fff7f9','#fbe4ec','#f0d8e1'],'Burgundy':['#541b31','#72253f','#faf6f0','#f3e2e3','#ebdcd8'],'Signature light':['#fbeef1','#72253f','#faf7f2','#f3e2e3','#ebdcd8'],'Sage':['#40503c','#4f6749','#f8f9f4','#e5ecdf','#dbe3d5'],'Midnight':['#1f2b49','#34477a','#f7f8fb','#e2e7f3','#d9dfec'],'Espresso':['#3d2a24','#7a5240','#fbf7f2','#f1e5da','#eaddd0'],'Espresso white':['#ffffff','#6b4a3b','#fbf8f4','#f1e7de','#eaddd0'],'Soft plum':['#46305f','#6d4b92','#faf7fd','#eee5f7','#e5dbf0'],'Editorial cream':['#2c1c20','#6e3a3f','#fbf8f0','#f1e8da','#e8ddcb'],'Espresso luxury':['#2b1d1f','#8d4f5e','#f6efe3','#eedcda','#e3d1c6'],'Coral':['#c9705a','#b45a45','#fff8f4','#fde4da','#f5d9ce'],'Teal':['#2f6f6b','#2f6f6b','#f5faf9','#dcefec','#d0e5e1'],'Cherry':['#8f1f2f','#a52a3c','#fff7f6','#f9dfe0','#f0d3d4'],'Butter':['#e8c86a','#8a6520','#fffcf2','#fbf0cc','#f0e4bd']};
const SWATCHES=['#541b31','#9c2b2b','#c9705a','#d4a5b0','#e3c87a','#ddc7a8','#9caf6e','#4f6b45','#4f68ae','#405d78','#2f736e','#72549c','#863a53','#a8446a'];
const lum=h=>{const n=parseInt(h.slice(1),16);return(.299*(n>>16)+.587*(n>>8&255)+.114*(n&255))/255};

const look=()=>get('look',{name:'Emilia Kelvin',theme:'Blush pink',side:'',hero:'',remind:0,goal:''});
const layout=()=>withNew(layout0());
const layout0=()=>{const l=S.layout;if(!l)return clone(DEF);if(S.v4)return l;const m=clone(l);
 if(!m.some(f=>f.id==='goals'))m.push(clone(DEF.find(f=>f.id==='goals')));
 for(const[fid,ids]of[['spirit',['theme','med','svc','oew','noo']],['beauty',['nails','home']]]){const f=m.find(x=>x.id===fid);if(f)for(const t of DEF.find(x=>x.id===fid).tabs)if(ids.includes(t.id)&&!(S.v3&&['svc','oew','noo'].includes(t.id))&&!f.tabs.some(x=>x.id===t.id))f.tabs.push(clone(t))}
 return m};
const events=()=>get('events',EVENTS);
const dayK=(d=today())=>get('day-'+d,{water:0,mood:'',checks:{},pri:['','',''],note:'',food:[]});
const setDay=(f,d=today())=>{const x=clone(dayK(d));f(x);set('day-'+d,x)};
const bdata=b=>get('b-'+b.id,b.type==='table'?(b.seed?rows(b.cols.map(colName),b.seed):[]):b.type==='note'?'':(b.seed||[]));
const colName=c=>c.split(':')[0];
const colType=c=>c.slice(colName(c).length+1);
function findBlock(id){for(const f of layout())for(const t of f.tabs)for(const b of t.blocks)if(b.id===id)return b}

/* ---------- folder art ---------- */
let svgN=0;
function rnd(seed){return()=>(seed=(seed*16807)%2147483647)/2147483647}
function texture(k){
 const r=rnd([...k].reduce((a,c)=>a*31+c.charCodeAt(0)|0,7)>>>1||5);
 const bg=c=>`<rect width="200" height="160" fill="${c}"/>`;
 const dots=(n,c,a,b,st)=>{let s='';for(let i=0;i<n;i++)s+=`<ellipse cx="${(r()*200)|0}" cy="${(r()*160)|0}" rx="${(a+r()*b).toFixed(1)}" ry="${(a+r()*b*.7).toFixed(1)}" fill="${c}" ${st||''}/>`;return s};
 const scales=(c,h,w,hh)=>{let s=bg(c);for(let y=0,i=0;y<160;y+=hh,i++)for(let x=-(i%2)*w/2;x<200;x+=w){const ww=w-3;s+=`<rect x="${x+r()*2}" y="${y+r()*2}" width="${ww}" height="${hh-3}" rx="${hh/3}" fill="${h}" stroke="#0007" stroke-width="1.5"/><path d="M${x+5} ${y+5}h${ww-12}" stroke="#fff5" stroke-width="2" stroke-linecap="round"/>`}return s};
 const stripes=(c,d)=>{let s=bg(c);for(let y=4;y<160;y+=17){const a=r()*14-7,b=r()*16-8;s+=`<path d="M-5 ${y}C50 ${y+a*2} 90 ${y+b*2} 130 ${y+a} S190 ${y+b} 205 ${y+4}C150 ${y+b+9} 90 ${y+a+4} -5 ${y+6}Z" fill="${d}"/>`}return s};
 switch(k){
  case'zebra':{let z=bg('#f4ead9');for(let y=-70;y<175;y+=17+r()*3){const a=r()*20-10;z+=`<path d="M-4 ${y}Q45 ${y+14+a} 96 ${y+52}L104 ${y+52}Q152 ${y+16-a} 204 ${y+2}L204 ${y+9}Q156 ${y+27} 106 ${y+63}L100 ${y+58}L94 ${y+63}Q48 ${y+22} -4 ${y+8}Z" fill="#1b1512"/>`}return z}
  case'pinkleo':return bg('#ee8fae')+dots(46,'#d4557f',4,4,'stroke="#a62e59" stroke-width="3" stroke-dasharray="8 5"')+dots(40,'#a62e59',1,1.5);
  case'croc':return scales('#3a0a16','#6d1a2c',30,23);
  case'croco2':return scales('#1c100b','#3d2418',18,14);
  case'black':return scales('#0d0d0f','#242428',26,13);
  case'rose':return scales('#8f2f55','#c45c82',24,19);
  case'dalm':return bg('#f7f1e6')+dots(55,'#1d1815',2,7);
  case'deer':return bg('#4a2e20')+dots(70,'#f5e8d5',1.5,3.5);
  case'fawn':return bg('#a8713f')+dots(60,'#fbeed6',1.5,3.5);
  case'leopard':return bg('#d4a465')+dots(40,'#9a6330',5,5,'stroke="#2a1a10" stroke-width="3" stroke-dasharray="9 5"')+dots(30,'#2a1a10',1,2);
  case'quilt':case'pink':{const c=k==='pink'?'#efa9c0':'#7b2138';let s=bg(c);for(let i=-160;i<360;i+=24)s+=`<path d="M${i} 0l160 160M${i+160} 0l-160 160" stroke="#fff6" stroke-width="1.3" stroke-dasharray="4 3" fill="none"/>`;return s}
  case'gingham':{let s=bg('#fff3f6');for(let i=0;i<200;i+=22)s+=`<rect x="${i}" width="11" height="160" fill="#d9668a" opacity=".45"/><rect y="${i}" width="200" height="11" fill="#d9668a" opacity=".45"/>`;return s}
  case'tweed':{let s=bg('#d9c7b8');for(let i=0;i<900;i++)s+=`<path d="M${r()*200|0} ${r()*160|0}l${r()*7-3} ${r()*7-3}" stroke="${['#5b3d35','#fff7ee','#b0586f','#8a6a58'][i%4]}" stroke-width="2"/>`;return s}
  case'heart':{let s=bg('#8c1f3f');for(let y=16;y<170;y+=26)for(let x=14+(y%52?13:0);x<200;x+=30)s+=`<text x="${x}" y="${y}" font-size="14" fill="#f7c9d6" text-anchor="middle">♥</text>`;return s}
  default:{const m={satin:['#f7d1dc','#c96a8b'],sage:['#c5d1b4','#66795a'],coral:['#f3b49b','#b65a45']}[k]||['#f7d1dc','#c96a8b'];const id='g'+(++svgN);return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${m[0]}"/><stop offset=".45" stop-color="${m[1]}"/><stop offset=".62" stop-color="${m[0]}"/><stop offset="1" stop-color="${m[1]}"/></linearGradient>`+bg(`url(#${id})`)}
 }
}
function folderSVG(f){
 const id='c'+(++svgN),tex=f.cover?`<image href="${src(f.cover)}" width="200" height="160" preserveAspectRatio="xMidYMid slice"/>`:texture(f.tex);
 return `<svg viewBox="0 0 200 160" aria-hidden="true"><clipPath id="${id}b"><path d="M6 22Q6 8 20 8H70Q80 8 86 18L90 24H180Q194 24 194 38V140Q194 154 180 154H20Q6 154 6 140Z"/></clipPath><clipPath id="${id}f"><rect x="3" y="42" width="194" height="115" rx="13"/></clipPath><g clip-path="url(#${id}b)">${tex}<rect width="200" height="160" fill="#000" opacity=".32"/></g><g clip-path="url(#${id}f)">${tex}</g><linearGradient id="${id}g" x1="0" y1="0" x2=".5" y2="1"><stop stop-color="#fff" stop-opacity=".3"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient><rect x="3" y="42" width="194" height="115" rx="13" fill="url(#${id}g)" stroke="#fff6"/></svg>`;
}
const folderLink=f=>`<a class="fold ${f.big?'big':''}" href="#f-${esc(f.id)}">${folderSVG(f)}<span class="ico">${esc(f.icon)}</span><b>${esc(f.name)}</b>${f.big?`<small class="mut">${esc(subtitle(f.id))}</small>`:''}</a>`;

/* ---------- events ---------- */
function occurs(e,d){
 if(d<e.date||(e.until&&d>e.until)||(e.skip||[]).includes(d))return false;
 if(e.repeat==='daily')return true;
 if(e.repeat==='weekly')return diff(e.date,d)%7===0;
 if(e.repeat==='monthly')return d.slice(8)===e.date.slice(8);
 if(e.repeat==='yearly')return d.slice(5)===e.date.slice(5);
 return d===e.date;
}
const onDay=d=>events().filter(e=>occurs(e,d)).sort((a,b)=>(a.start||'').localeCompare(b.start||''));
const chip=(e,d)=>`<button class="ev" style="background:${TYPES[e.type]||TYPES.Other}" data-a="ev" data-id="${esc(e.id)}" data-d="${d}">${esc((e.start?e.start+' ':'')+e.title)}</button>`;
function monthGrid(y,m,type){
 const first=new Date(y,m,1),start=addD(first,-first.getDay()),n=Math.ceil((first.getDay()+new Date(y,m+1,0).getDate())/7)*7;
 let s='<div class="scroll"><div style="min-width:560px"><div class="month">'+DAYS.map(d=>`<div class="cell" style="min-height:0"><b>${d}</b></div>`).join('');
 for(let i=0;i<n;i++){const x=addD(start,i),d=iso(x),ev=onDay(d).filter(e=>type?type.split(',').includes(e.type):e.repeat!=='daily');
  s+=`<div class="cell ${x.getMonth()!==m?'off':''} ${d===today()?'today':''}" data-a="newev" data-d="${d}" ${type?`data-type="${type.split(',')[0]}"`:''}><span class="n">${x.getDate()}</span>${ev.slice(0,4).map(e=>chip(e,d)).join('')}${ev.length>4?`<span class="mut">+${ev.length-4} more</span>`:''}</div>`}
 return s+'</div></div></div>';
}
const nav=(k,label)=>`<span style="white-space:nowrap"><button data-a="shift" data-k="${k}" data-n="-1" aria-label="Previous">‹</button> <b>${label}</b> <button data-a="shift" data-k="${k}" data-n="1" aria-label="Next">›</button></span>`;
const cur={week:0,month:0,cal:0,money:0};
const mon=k=>{const n=new Date();return new Date(n.getFullYear(),n.getMonth()+cur[k],1)};

/* ---------- shared cards ---------- */
const card=(title,body,extra,cls)=>`<section class="card ${cls||''}"><div class="ch"><h3>${title}</h3>${extra||''}</div>${body}</section>`;
function dailyCard(title){
 const list=get('daily',DAILY),d=dayK();
 return card(title||'Daily habits',list.map(i=>`<div class="row"><input type="checkbox" data-c="daily" data-id="${i.id}" ${d.checks[i.id]?'checked':''} aria-label="Done"><input class="${d.checks[i.id]?'done':''}" value="${esc(i.t)}" data-i="daily" data-id="${i.id}" aria-label="Item"><button class="x" data-a="deldaily" data-id="${i.id}" aria-label="Delete">×</button></div>`).join('')+addForm('daily','Add a daily habit'));
}
const addForm=(kind,ph,id)=>`<form class="add" data-f="${kind}" data-id="${id||''}"><input name="t" placeholder="${ph}" aria-label="${ph}" autocomplete="off"><button class="p">Add</button></form>`;
function todoCard(){
 const t=get('tasks',[]),d=today(),open=t.filter(x=>!x.done||x.doneOn===d);
 return card('To-do list',(open.map(taskRow).join('')||'<p class="mut">Nothing yet. Add your first to-do.</p>')+addForm('task','Add a to-do for today'),'<a href="#tasks" class="mut">All tasks</a>');
}
const taskRow=x=>`<div class="row"><input type="checkbox" data-c="task" data-id="${x.id}" ${x.done?'checked':''} aria-label="Done"><input class="${x.done?'done':''}" value="${esc(x.t)}" data-i="task" data-id="${x.id}" aria-label="Task"><input type="date" value="${esc(x.due)}" data-i="due" data-id="${x.id}" style="width:135px" aria-label="Due date"><button class="x" data-a="deltask" data-id="${x.id}" aria-label="Delete">×</button></div>`;
function waterCard(){
 const n=dayK().water,L=look(),g=+L.goal,h=g?Math.min(n/g,1)*90:Math.min(n*10,90);
 return card('Water',`<div style="display:flex;gap:16px;align-items:center"><svg width="70" height="104" viewBox="0 0 70 104" aria-hidden="true"><clipPath id="glass"><path d="M7 5H63L55 99H15Z"/></clipPath><rect clip-path="url(#glass)" y="${99-h}" width="70" height="${h}" fill="var(--accent)" opacity=".6"/><path d="M5 4H65L56 100H14Z" fill="none" stroke="var(--accent)" stroke-width="2"/></svg><div><div><span class="big-num">${n}</span> ${g?'of '+g+' ':''}glasses</div><button class="p" data-a="water" data-n="1">+ Glass</button> <button data-a="water" data-n="-1" aria-label="Remove a glass">−</button></div></div>
 <div style="display:flex;gap:8px;margin-top:10px"><label class="mut">Daily goal<input type="number" min="1" data-i="look" data-id="goal" data-r="1" value="${esc(L.goal)}" placeholder="you choose"></label><label class="mut">Remind me<select data-i="look" data-id="remind">${[[0,'Off'],[30,'Every 30 min'],[60,'Every hour'],[90,'Every 90 min'],[120,'Every 2 hours']].map(o=>`<option value="${o[0]}" ${+L.remind===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></label></div>`);
}
const MOODS=[['rough','Rough','#c9d3f2','M16 31q8-7 16 0'],['low','Low','#d8ccf0','M17 30q7-4 14 0'],['okay','Okay','#ffe3a8','M18 29h12'],['good','Good','#ffc9b5','M16 27q8 7 16 0'],['great','Great','#ffb3cf','M15 26q9 14 18 0z'],['sleepy','Sleepy','#cfe6d8','M21 30a3 3 0 1 0 6 0a3 3 0 1 0-6 0']];
function face([k,name,c,mouth]){
 const eyes=k==='great'?'<path d="M11 20q4-6 8 0M29 20q4-6 8 0" fill="none"/>':k==='sleepy'?'<path d="M11 20q4 4 8 0M29 20q4 4 8 0" fill="none"/>':'<g fill="#4a2233" stroke="none"><ellipse cx="16" cy="20" rx="3" ry="3.8"/><ellipse cx="32" cy="20" rx="3" ry="3.8"/></g><g fill="#fff" stroke="none"><circle cx="17" cy="18.5" r="1.2"/><circle cx="33" cy="18.5" r="1.2"/></g>';
 const extra=k==='rough'?'<path d="M12 26q-3 5 0 6t0-6z" fill="#7fb4ff" stroke="none"/>':k==='great'?'<path d="M31 4l9-4v11zM31 4l-9-4v11z" fill="#d9467c" stroke="none"/><circle cx="31" cy="4" r="2.6" fill="#a62e59" stroke="none"/>':k==='sleepy'?'<text x="37" y="10" font-size="11" fill="#4a2233" stroke="none">z</text>':'';
 return `<svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true"><circle cx="24" cy="25" r="22" fill="${c}"/><g stroke="#4a2233" stroke-width="2" stroke-linecap="round">${eyes}<path d="${mouth}" fill="${k==='great'?'#a62e59':'none'}"/></g><ellipse cx="10" cy="27" rx="4" ry="2.4" fill="#f0719a" opacity=".55"/><ellipse cx="38" cy="27" rx="4" ry="2.4" fill="#f0719a" opacity=".55"/>${extra}</svg>`;
}
const moodRow=()=>`<div class="moods">${MOODS.map(m=>`<button class="${dayK().mood===m[0]?'on':''}" data-a="mood" data-m="${m[0]}" aria-pressed="${dayK().mood===m[0]}">${face(m)}<span>${m[1]}</span></button>`).join('')}</div>`;
const feelCard=extra=>`<section class="card feel"><h3><i>How are you</i> today, lovely? 🎀</h3>${moodRow()}${extra||''}</section>`;
function progressCard(){
 const list=get('daily',DAILY),d=dayK(),done=list.filter(i=>d.checks[i.id]).length,L=look(),
  td=get('tasks',[]).filter(x=>x.done&&x.doneOn===today()).length;
 const line=(n,a,b)=>`<div class="row" style="display:block"><div style="display:flex;justify-content:space-between"><span>${n}</span><b>${a}${b?' / '+b:''}</b></div>${b?`<div class="bar"><i style="width:${Math.min(a/b,1)*100}%"></i></div>`:''}</div>`;
 const bible=get('bible',{done:{}}),bn=Object.keys(bible.done).length;
 return card('My progress',line('Daily habits',done,list.length)+line('Water',d.water,+L.goal||0)+line('Tasks done today',td)+line('Bible plan days',bn,365));
}
function glanceCard(){const d=today(),ev=onDay(d);return card('My day at a glance',ev.map(e=>`<div class="row"><span class="mut" style="width:88px;flex:none">${e.start?esc(e.start+(e.end?'–'+e.end:'')):'Anytime'}</span><span style="flex:1;min-width:0">${chip({...e,start:''},d)}</span></div>`).join('')||'<p class="mut">A free day. Add something lovely.</p>',`<button data-a="newev" data-d="${d}">+ Add</button>`)}
function meetCard(){const out=[];for(let i=0;i<60&&out.length<5;i++){const d=iso(addD(new Date(),i));onDay(d).filter(e=>e.type==='Meeting').forEach(e=>out.push([d,e]))}
 return card('My meetings',out.map(([d,e])=>`<div class="row"><span class="mut" style="width:88px;flex:none">${pd(d).toLocaleDateString('en-GB',{day:'numeric',month:'short'})}</span><span style="flex:1;min-width:0">${chip(e,d)}</span></div>`).join('')||'<p class="mut">No meetings in the next 60 days.</p>',`<button data-a="newev" data-d="${today()}" data-type="Meeting">+ Meeting</button>`)}
const timer={left:25*60,len:25,end:0};
const tleft=()=>timer.end?Math.max(0,Math.round((timer.end-Date.now())/1000)):timer.left;
const fmt=s=>pad(Math.floor(s/60))+':'+pad(s%60);
function habitsBody(){const list=get('daily',DAILY),n=new Date(),s=addD(n,-((n.getDay()+6)%7)),ds=[...Array(7)].map((_,i)=>iso(addD(s,i)));
 return `<div class="scroll"><table><tr><th>Habit</th>${ds.map(d=>`<th>${DAYS[pd(d).getDay()]}</th>`).join('')}</tr>${list.map(i=>`<tr><td style="min-width:150px">${esc(i.t)}</td>${ds.map(d=>`<td class="s"><input type="checkbox" data-c="habit" data-id="${i.id}" data-d="${d}" ${dayK(d).checks[i.id]?'checked':''} aria-label="${esc(i.t)} ${d}"></td>`).join('')}</tr>`).join('')}</table></div>`}

/* ---------- photos ---------- */
const img=(a,alt)=>`<img src="${src(a)}" alt="${esc(alt||'My photo')}">`;
let pickCb=null;
function pick(cb){if(!assets){toast('Photo upload works when you open the published planner while signed in.');return}pickCb=cb;$('#file').value='';$('#file').click()}
async function shrink(file){try{const b=await createImageBitmap(file),k=Math.min(1,1400/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(r,'image/jpeg',.82))}catch(e){return file}}
$('#file').addEventListener('change',async e=>{const f=e.target.files[0],cb=pickCb;if(!f||!cb)return;toast('Uploading your photo…');try{const r=await assets.upload(await shrink(f));cb(r.id);toast('Photo added 💗');render()}catch(err){toast('That photo could not upload: '+(err.message||'try a JPG or PNG.'))}});
const drop=key=>`<button class="drop" data-a="addph" data-k="${key}">＋<br>Add photo</button>`;
function gallery(key){return `<div class="gal">${get(key,[]).map(p=>`<div class="ph">${img(p.a,p.c)}<button data-a="delph" data-k="${key}" data-id="${p.id}" aria-label="Remove photo">×</button><input value="${esc(p.c)}" placeholder="Caption" data-i="cap" data-k="${key}" data-id="${p.id}" aria-label="Caption"></div>`).join('')}<div class="ph">${drop(key)}</div></div>`}

/* ---------- blocks ---------- */
function cell(b,r,c){
 const n=colName(c),t=colType(c),v=r[n]??'',a=`data-i="cell" data-b="${b.id}" data-id="${r.id}" data-col="${esc(n)}" aria-label="${esc(n)}"`;
 if(t==='check')return `<input type="checkbox" ${a} ${v?'checked':''}>`;
 if(t==='long')return `<textarea ${a} style="min-width:260px">${esc(v)}</textarea>`;
 if(t&&t!=='date'&&t!=='number')return `<select ${a}><option value=""></option>${t.split('|').map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select>`;
 return `<input type="${t||'text'}" ${t==='number'?'step="any"':''} value="${esc(v)}" ${a}>`;
}
function chart(b,data){
 if(b.chart==='count'){const col=b.cols.find(c=>b.cc?colName(c)===b.cc:c.startsWith('Status'));if(!col)return'';const n=colName(col),m={};data.forEach(r=>{if(r[n])m[r[n]]=(m[r[n]]||0)+1});const max=Math.max(...Object.values(m),1);
  return Object.entries(m).map(([k,v])=>`<div style="display:flex;gap:8px;align-items:center;margin-top:5px"><span class="mut" style="width:90px">${esc(k)}</span><div class="bar" style="flex:1"><i style="width:${v/max*100}%"></i></div><b>${v}</b></div>`).join('')}
 const yc=b.cols.find(c=>b.y?colName(c)===b.y:c.endsWith(':number'));if(!yc)return'';const n=colName(yc);
 const pts=data.filter(r=>r.Date&&r[n]!==''&&r[n]!=null).sort((a,b)=>a.Date.localeCompare(b.Date));
 if(pts.length<2)return'<p class="mut">Your chart appears after two dated entries.</p>';
 const v=pts.map(r=>+r[n]),lo=Math.min(...v),hi=Math.max(...v),X=i=>20+i*360/(pts.length-1),Y=x=>hi===lo?55:90-(x-lo)/(hi-lo)*70;
 return `<p class="mut">${esc(n)}: lowest ${lo}, highest ${hi}, latest ${v[v.length-1]}</p><svg viewBox="0 0 400 100" style="width:100%" role="img" aria-label="${esc(n)} over time"><polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${v.map((x,i)=>X(i)+','+Y(x)).join(' ')}"/>${v.map((x,i)=>`<circle cx="${X(i)}" cy="${Y(x)}" r="3" fill="var(--accent)"><title>${esc(pts[i].Date)}: ${x}</title></circle>`).join('')}</svg>`;
}
const OUTFITS=[['Brunch','Cream wide-leg trousers, terracotta wrap top, gold hoops','#f3e6d0','#c2623f','#d4a017'],['Boardroom','Camel blazer, chocolate column trousers, warm ivory blouse','#c19a6b','#4a2c20','#f8f0df'],['Church','Coral midi dress, nude heels, gold bangle','#e9785b','#c99a7c','#cfa13a'],['City day','Olive utility skirt, peach knit, tan loafers','#6b6b2f','#f2b08a','#a9713f'],['Date night','Warm red satin slip, camel coat, gold sandals','#b23a2e','#c19a6b','#cfa13a'],['Holiday','Mustard linen set, rust headscarf, woven bag','#d19a22','#a4452a','#caa877']];
const PALS=[['Sunset','#c2623f','#e9785b','#f2b08a','#f8f0df'],['Earth','#4a2c20','#a9713f','#c19a6b','#6b6b2f'],['Jewel','#b23a2e','#d19a22','#1f6f6a','#7a2340'],['Soft girl','#f4a6a0','#f7c9b6','#fbe3d0','#cfa13a']];
function widget(b){
 const k='b-'+b.id;
 switch(b.w){
  case'moneychart':return moneyChart();
  case'themes':return themesUI();
  case'meditate':return meditateUI();
  case'bible':{const st=get('bible',{start:'2027-01-01',done:{}}),auto=Math.min(365,Math.max(1,diff(st.start,today())+1)),n=cur.bible||auto;return `<p class="mut">Day ${n} of 365 · ${esc(nice(iso(addD(pd(st.start),n-1))))}</p><h2 style="margin:6px 0">${esc(reading(n))}</h2><p>${nav('bible','Day '+n)}</p><label class="row"><input type="checkbox" data-c="bible" data-id="${n}" ${st.done[n]?'checked':''}> I read today’s portion</label><div class="bar" style="margin:10px 0"><i style="width:${Object.keys(st.done).length/3.65}%"></i></div><p class="mut">${Object.keys(st.done).length} days completed</p><label class="mut">Plan start date <input type="date" data-i="bstart" value="${esc(st.start)}"></label>`}
  case'kcal':{const d=dayK(),sum=d.food.reduce((a,f)=>a+(+f.k||0),0),tg=look().kcal||'';return `<div><span class="big-num">${sum}</span> kcal${tg?' of '+esc(tg):''}</div>${d.food.map((f,i)=>`<div class="row"><span style="flex:1">${esc(f.n)}</span><b>${esc(f.k)}</b><button class="x" data-a="delfood" data-id="${i}" aria-label="Delete">×</button></div>`).join('')}<form class="add" data-f="food"><input name="t" placeholder="Food" aria-label="Food"><input name="k" type="number" min="0" placeholder="kcal" aria-label="Calories" style="width:90px"><button class="p">Add</button></form><label class="mut">My daily target <input type="number" data-i="look" data-id="kcal" data-r="1" value="${esc(tg)}" placeholder="you choose"></label>`}
  case'level':{const at=get(k,'A1');return `<p>${['A1','A2','B1','B2','C1','C2'].map(l=>`<button class="${l===at?'p':''}" data-a="level" data-k="${k}" data-l="${l}">${l}</button>`).join(' ')}</p><p class="mut" style="margin-top:8px">Now ${esc(at)}. Aiming for C2.</p>`}
  case'streak':{const id=(get('daily',DAILY).find(i=>/german/i.test(i.t))||{}).id;if(!id)return'<p class="mut">Add “German practice” to your daily habits to see a streak.</p>';let n=0,x=new Date();if(!dayK().checks[id])x=addD(x,-1);while(n<999&&dayK(iso(x)).checks[id]){n++;x=addD(x,-1)}return `<div><span class="big-num">${n}</span> day streak 🔥</div><label class="row"><input type="checkbox" data-c="daily" data-id="${id}" ${dayK().checks[id]?'checked':''}> I practised German today</label>`}
  case'countdown':{let name,date;if(b.fixed)[name,date]=b.fixed;else{const src=findBlock(b.src);const next=src?bdata(src).filter(r=>r[b.date]>=today()).sort((x,y)=>x[b.date].localeCompare(y[b.date]))[0]:null;if(next){name=next[b.label];date=next[b.date]}}
   if(!date)return'<p class="mut">Add a “From” date to a trip to start the countdown.</p>';const n=diff(today(),date);return `<div><span class="big-num">${Math.abs(n)}</span> days ${n>=0?'to go':'since'}</div><p>${esc(name)} · ${esc(nice(date))}</p>`}
  case'habits':return habitsBody();
  case'typecal':{const m=mon('cal'),pre=iso(m).slice(0,7);let c=0;for(let i=1;i<=new Date(m.getFullYear(),m.getMonth()+1,0).getDate();i++)c+=onDay(pre+'-'+pad(i)).filter(e=>b.etype.split(',').includes(e.type)).length;return `<p style="margin-bottom:8px">${nav('cal',MONTHS[m.getMonth()]+' '+m.getFullYear())} <span class="pill">${c} planned</span> <span class="mut">Tap a day to add.</span></p>`+monthGrid(m.getFullYear(),m.getMonth(),b.etype)}
  case'library':{return `<div class="grid">${MONTHS.map((m,i)=>`<div><h3>${m}</h3><div class="gal" style="grid-template-columns:1fr 1fr">${[0,1].map(j=>{const key=`lib-${i}-${j}`,v=get(key,{t:'',a:'',d:false});return `<div class="ph">${v.a?img(v.a,v.t)+`<button data-a="delslot" data-k="${key}" aria-label="Remove cover">×</button>`:`<button class="drop" data-a="slot" data-k="${key}">＋<br>Cover</button>`}<input value="${esc(v.t)}" placeholder="Book ${j+1}" data-i="slot" data-k="${key}" aria-label="Book title"><label class="mut"><input type="checkbox" data-c="slot" data-k="${key}" ${v.d?'checked':''}> read</label></div>`}).join('')}</div></div>`).join('')}</div>`}
  case'photocal':{const i=cur.pm??new Date().getMonth();const tip=['Fresh start','Love','Bloom','Easter and rest','Green days','Summer prep','Golden hour','Travel','Soft routines','Cosy','Gratitude','Celebrate'][i];return `<p>${MONTHS.map((m,j)=>`<button class="${i===j?'p':''}" data-a="pm" data-m="${j}">${m.slice(0,3)}</button>`).join(' ')}</p><h2 style="margin:12px 0 4px">${MONTHS[i]}: ${tip}</h2><p class="mut">Save Pinterest inspo to your phone, then add it here beside your own memories. <a href="https://www.pinterest.com/search/pins/?q=${encodeURIComponent(MONTHS[i]+' photo inspo aesthetic')}" target="_blank" rel="noopener">Find inspo ↗</a></p><h3 style="margin:12px 0 8px">Inspo</h3>${gallery('pci-'+i)}<h3 style="margin:14px 0 8px">My memories</h3>${gallery('pcm-'+i)}<h3 style="margin:14px 0 8px">Intentions and favourite moments</h3><textarea data-i="raw" data-k="pcn-${i}" aria-label="Intentions">${esc(get('pcn-'+i,''))}</textarea>`}
  case'money':{const m=mon('money'),pre=iso(m).slice(0,7),tb=findBlock('fi-tx'),bb=findBlock('fi-bud'),tx=(tb?bdata(tb):[]).filter(r=>(r.Date||'').startsWith(pre));
   const sum=t=>tx.filter(r=>r.Type===t).reduce((a,r)=>a+(+r['Amount €']||0),0),inc=sum('Income'),ex=sum('Expense'),sv=sum('Savings'),iv=sum('Investment'),bud=(bb?bdata(bb):[]).reduce((a,r)=>a+(+r['Budget €']||0),0),e=v=>'€'+v.toLocaleString('en-GB',{maximumFractionDigits:2});
   const cats={};tx.filter(r=>r.Type==='Expense').forEach(r=>cats[r.Category||'Other']=(cats[r.Category||'Other']||0)+(+r['Amount €']||0));
   const col=['#c9b8ee','#e8a982','#e59ab0','#a8cbe8','#9cc79a','#f1dc9a','#c0567e','#7a2340','#8a6d5c','#2f7a78'];let off=25,ring='',leg='';Object.entries(cats).forEach(([c,v],i)=>{const p=ex?v/ex*100:0;ring+=`<circle r="15.9" cx="21" cy="21" fill="none" stroke="${col[i%10]}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${off}"/>`;off-=p;leg+=`<div class="row"><span style="width:12px;height:12px;border-radius:6px;background:${col[i%10]}"></span><span style="flex:1">${esc(c)}</span><b>${e(v)}</b></div>`});
   const li=(a,v)=>`<div class="row" style="justify-content:space-between"><span>${a}</span><b>${v}</b></div>`;
   return `<p>${nav('money',MONTHS[m.getMonth()]+' '+m.getFullYear())}</p><div class="grid"><div>${li('Income',e(inc))}${li('Expenses',e(ex))}${li('Put into savings',e(sv))}${li('Invested',e(iv))}${li('Remaining balance',e(inc-ex-sv-iv))}${bud?li('Left in budget',e(bud-ex)):''}</div><div><h3>Where it goes</h3>${ex?`<svg viewBox="0 0 42 42" style="width:150px;display:block;margin:6px auto">${ring}</svg>${leg}`:'<p class="mut">Add an expense below to see your chart.</p>'}</div></div>`}
  case'savings':{const l=get(k,[]);return l.map(g=>`<div style="margin-bottom:12px"><div class="add"><input value="${esc(g.t)}" data-i="sav" data-k="${k}" data-id="${g.id}" data-col="t" aria-label="Goal"><button class="x" data-a="delitem" data-k="${k}" data-id="${g.id}" aria-label="Delete">×</button></div><div class="add"><input type="number" placeholder="saved €" value="${esc(g.s)}" data-i="sav" data-k="${k}" data-id="${g.id}" data-col="s" data-r="1" aria-label="Saved"><input type="number" placeholder="target €" value="${esc(g.g)}" data-i="sav" data-k="${k}" data-id="${g.id}" data-col="g" data-r="1" aria-label="Target"></div><div class="bar" style="margin-top:6px"><i style="width:${+g.g?Math.min(g.s/g.g,1)*100:0}%"></i></div></div>`).join('')+addForm('sav','New savings goal',k)}
  case'palette':{const l=get(k,PALS.map((p,i)=>({id:'p'+i,n:p[0],c:p.slice(1)})));return '<div class="grid">'+l.map(p=>`<div><div class="add" style="margin:0 0 6px"><input value="${esc(p.n)}" data-i="pal" data-k="${k}" data-id="${p.id}" aria-label="Palette name" style="max-width:220px"></div><div>${p.c.map((c,i)=>`<input type="color" class="sw" value="${esc(c)}" data-i="swatch" data-k="${k}" data-id="${p.id}" data-n="${i}" aria-label="Colour ${i+1}">`).join(' ')}</div></div>`).join('')+'</div><p class="mut">Tap any colour to change it.</p>'}
  case'outfits':{const l=get(k,OUTFITS.map((o,i)=>({id:'o'+i,n:o[0],t:o[1],c:o.slice(2),a:''})));return `<div class="gal" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">${l.map(o=>`<div class="ph" style="border:1px solid var(--line);border-radius:16px;padding:8px;align-self:start">${o.a?img(o.a,o.n):`<button class="drop" data-a="fitph" data-k="${k}" data-id="${o.id}" style="aspect-ratio:auto;height:210px;background:linear-gradient(160deg,${o.c.map((c,i)=>`${esc(c)} ${i*33}% ${(i+1)*34}%`).join(',')});color:#fff;text-shadow:0 1px 4px #000a">＋ Add my photo</button>`}<button data-a="delitem" data-k="${k}" data-id="${o.id}" aria-label="Delete outfit">×</button><input value="${esc(o.n)}" data-i="fit" data-k="${k}" data-id="${o.id}" data-col="n" aria-label="Occasion" style="font-weight:600"><textarea data-i="fit" data-k="${k}" data-id="${o.id}" data-col="t" aria-label="Outfit" style="min-height:70px;font-size:12px">${esc(o.t)}</textarea></div>`).join('')}</div>`+addForm('outfit','New outfit occasion',k)}
 }
 return'';
}
const MTH=[['Faith','Hebrews 11:1; Hebrews 11:6; Romans 10:17; Mark 11:22-24; 2 Corinthians 5:7'],['Love','1 Corinthians 13:4-7; John 3:16; Romans 5:8; 1 John 4:7-12; John 13:34-35'],['Prayer','Matthew 6:5-13; 1 Thessalonians 5:16-18; Philippians 4:6-7; James 5:16; Luke 18:1'],['Hope and new life','Luke 24:1-7; Romans 15:13; 1 Peter 1:3; Romans 8:11; John 11:25'],['Wisdom','James 1:5; Proverbs 3:5-6; Proverbs 4:7; Proverbs 9:10; James 3:17'],['The Holy Spirit','John 14:26; Acts 1:8; Galatians 5:22-23; Romans 8:14; John 16:13'],['Service','Mark 10:45; 1 Peter 4:10; Colossians 3:23-24; Galatians 5:13; Matthew 25:21'],['Obedience','John 14:15; 1 Samuel 15:22; James 1:22; Deuteronomy 28:1; Luke 6:46-49'],['Purpose','Jeremiah 29:11; Ephesians 2:10; Romans 8:28; Proverbs 19:21; 2 Timothy 1:9'],['Character','2 Peter 1:5-8; Proverbs 31:25-30; James 1:19; Colossians 3:12-14; Romans 5:3-4'],['Gratitude','1 Thessalonians 5:18; Psalm 100; Psalm 103:1-5; Colossians 3:15-17; Philippians 4:4'],['Joy and peace','Isaiah 9:6; Luke 2:10-14; John 14:27; Nehemiah 8:10; Philippians 4:7']];
const monthNow=()=>new Date().getFullYear()<2027?0:new Date().getMonth();
const themeOf=i=>get('theme-'+i,{name:MTH[i][0],verses:MTH[i][1].split('; ').map((t,j)=>({id:'v'+j,t,d:false})),sermons:[{id:'a',t:'',d:false},{id:'b',t:'',d:false},{id:'c',t:'',d:false},{id:'d',t:'',d:false}],books:[{id:'a',t:'',d:false},{id:'b',t:'',d:false}],notes:''});
function themesUI(){
 const i=cur.th??monthNow(),m=themeOf(i);
 const list=(key,title,ph,add)=>`<div class="card"><h3>${title}</h3>${m[key].map(x=>`<div class="row"><input type="checkbox" data-c="th" data-m="${i}" data-k="${key}" data-id="${x.id}" ${x.d?'checked':''} aria-label="Done"><input value="${esc(x.t)}" placeholder="${ph}" data-i="th" data-m="${i}" data-k="${key}" data-id="${x.id}" aria-label="${title}"></div>`).join('')}<div class="add"><button data-a="thadd" data-m="${i}" data-k="${key}">+ ${add}</button></div></div>`;
 return `<div class="monthpick">${MONTHS.map((n,j)=>`<button class="${i===j?'p':''}" data-a="th" data-m="${j}">${n.slice(0,3)}</button>`).join('')}</div>
 <div class="love"><span class="bow">🕊️</span><p>${MONTHS[i]}, my month of</p><input class="thname" value="${esc(m.name)}" data-i="thn" data-m="${i}" aria-label="Theme"></div>
 <div class="grid">${list('verses','📖 Scriptures to meditate on','Scripture','Add scripture')}${list('sermons','🎧 Sermons to listen to','Title and preacher','Add sermon')}${list('books','📚 Books to read','Book title','Add book')}</div>
 <p><a href="https://www.youtube.com/results?search_query=${encodeURIComponent('sermon on '+m.name)}" target="_blank" rel="noopener">Find sermons on ${esc(m.name)} ↗</a></p><h3 style="margin:10px 0 6px">What God taught me this month</h3><textarea data-i="thnotes" data-m="${i}" aria-label="Lessons">${esc(m.notes)}</textarea>`;
}
function meditateUI(){
 const i=monthNow(),m=themeOf(i),v=m.verses.filter(x=>x.t),k=Math.max(0,diff('2027-01-01',today())),verse=v.length?v[(k+(cur.vs||0))%v.length].t:'Add a scripture in Monthly themes';
 return `<div class="love"><span class="bow">🤍</span><p>${esc(verse)}</p><button data-a="verse">Another verse</button> <a style="color:#fff" href="https://www.biblegateway.com/passage/?search=${encodeURIComponent(verse)}" target="_blank" rel="noopener">Read it ↗</a></div>
 <div class="steps">${[['1 · Read','Read it slowly, three times.'],['2 · Reflect','What word stands out to you?'],['3 · Pray','Speak it back to God.'],['4 · Rest','Sit quietly, then write it down.']].map(x=>`<div><b>${x[0]}</b><br>${x[1]}</div>`).join('')}</div>
 <div style="text-align:center;margin-top:10px"><div class="big-num" data-clock>${fmt(tleft())}</div><button class="p" data-a="tstart">${timer.end?'Pause':'Start quiet time'}</button> <button data-a="treset">Reset</button> <label class="mut">Minutes <input type="number" min="1" data-i="tlen" value="${timer.len}" style="width:80px"></label></div>`;
}
function blockHTML(b){
 const k='b-'+b.id;let body='',wide=b.wide||b.type==='gallery'||['themes','meditate','typecal','library','photocal','money','moneychart','palette','outfits','habits'].includes(b.w);
 if(b.type==='check'){body=bdata(b).map(i=>`<div class="row"><input type="checkbox" data-c="item" data-k="${k}" data-id="${i.id}" ${i.d?'checked':''} aria-label="Done"><input class="${i.d?'done':''}" value="${esc(i.t)}" data-i="item" data-k="${k}" data-id="${i.id}" aria-label="Item"><button class="x" data-a="delitem" data-k="${k}" data-id="${i.id}" aria-label="Delete">×</button></div>`).join('')+addForm('item','Add item',k)+(bdata(b).some(i=>i.d)?`<button class="x" data-a="untick" data-k="${k}">Untick all</button>`:'')}
 else if(b.type==='table'){const d=bdata(b);body=(b.chart==='invest'?investBars(d):b.chart?chart(b,d):'')+`<div class="scroll"><table><tr>${b.cols.map(c=>`<th>${esc(colName(c))}</th>`).join('')}<th></th></tr>${d.map(r=>`<tr>${b.cols.map(c=>`<td>${cell(b,r,c)}</td>`).join('')}<td class="s"><button class="x" data-a="delrow" data-b="${b.id}" data-id="${r.id}" aria-label="Delete row">×</button></td></tr>`).join('')}</table></div><div class="add"><button class="p" data-a="addrow" data-b="${b.id}">+ Add row</button></div>`}
 else if(b.type==='note')body=`<textarea data-i="raw" data-k="${k}" placeholder="${esc(b.ph||'Write here…')}" aria-label="${esc(b.title)}" style="${b.tall?'min-height:260px':''}">${esc(get(k,''))}</textarea>`;
 else if(b.type==='goals')body=bdata(b).map(g=>`<div style="margin-bottom:8px"><div class="add" style="margin:0"><input type="checkbox" data-c="goal" data-k="${k}" data-id="${g.id}" ${+g.p>=100?'checked':''} aria-label="Completed"><input value="${esc(g.t)}" data-i="item" data-k="${k}" data-id="${g.id}" aria-label="Goal"><span class="pill" data-pct="${g.id}">${g.p}%</span><button class="x" data-a="delitem" data-k="${k}" data-id="${g.id}" aria-label="Delete">×</button></div><input type="range" max="100" step="5" value="${g.p}" data-i="pct" data-k="${k}" data-id="${g.id}" aria-label="Progress"></div>`).join('')+addForm('goal','Add a goal',k);
 else if(b.type==='gallery')body=gallery(k);
 else body=widget(b);
 return card(esc(b.title),body,`<button class="x" data-a="editblock" data-b="${b.id}" aria-label="Edit section">✎ Edit</button>`,wide?'wide':'');
}

/* ---------- pages ---------- */
const head=(t,sub,right)=>`<div class="head"><div><h1>${t}</h1><div class="mut">${sub||''}</div></div><div>${right||''}</div></div>`;
const rowsOf=id=>{const b=findBlock(id);return b?bdata(b):[]};
const inDays=d=>{const n=diff(today(),d);return n===0?'today':n===1?'tomorrow':'in '+n+' days'};
function subtitle(id){
 const next=(bid,l,d)=>rowsOf(bid).filter(r=>r[d]>=today()).sort((a,b)=>a[d].localeCompare(b[d])).map(r=>r[l]+', '+inDays(r[d]))[0];
 if(id==='trips'){const t=upcoming()[0];return t?t.place+', '+inDays(t.from):'Where to next?'}
 if(id==='projects')return next('pj-list','Project','Deadline')||'Start something';
 if(id==='challenges'){const l=chals().filter(c=>!finished(c)&&c.start<=today()&&!c.done[today()]).length;return l?l+' to tick today':chals().length?'All ticked 🎀':'Start something'}
 return'';
}
const CHAL0=[{id:'social',name:'1-month social media challenge',days:31,start:'2027-01-01',tex:'pinkleo',done:{}}];
const chals=()=>get('challenges',CHAL0);
const count=c=>Object.keys(c.done).length;
const finished=c=>count(c)>=c.days;
function streak(c){let x=new Date(),n=0;if(!c.done[iso(x)])x=addD(x,-1);while(c.done[iso(x)]){n++;x=addD(x,-1)}return n}
function longest(c){let best=0,run=0,prev='';Object.keys(c.done).sort().forEach(d=>{run=prev&&diff(prev,d)===1?run+1:1;prev=d;best=Math.max(best,run)});return best}
const TEMPLATES=[['1-month social media challenge',30,'pinkleo'],['75 Hard',75,'leopard'],['75 Soft',75,'pinkleo'],['30-day reading challenge',30,'heart'],['No-spend challenge',30,'quilt'],['Journaling challenge',30,'satin'],['Study consistency challenge',30,'croco2'],['German every day',30,'black'],['Move my body',30,'coral'],['Spiritual growth challenge',30,'deer']];
const swatch=(t,h,w=200)=>`<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%;display:block">${texture(t)}</svg>`;
function challengeCard(c){
 const n=count(c),ticked=c.done[today()],early=c.start>today(),pct=Math.round(n/c.days*100),end=iso(addD(pd(c.start),c.days-1));
 const short=d=>pd(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
 return `<section class="card chal"><div class="cover">${swatch(c.tex,90)}<button data-a="chdel" data-id="${c.id}" aria-label="Delete challenge">×</button></div>${ring(pct,pct+'%',76)}<h3>${esc(c.name)}</h3><p class="mut">${short(c.start)} to ${short(end)}</p><div class="stats"><div><b>${n}</b>done</div><div><b>${streak(c)}</b>streak</div><div><b>${c.days-n}</b>days left</div></div><div class="dots">${[...Array(c.days)].map((_,i)=>`<i class="${i<n?'f':''}"></i>`).join('')}</div><button class="p wide-btn" data-a="chtick" data-id="${c.id}" ${early||finished(c)?'disabled':''}>${finished(c)?'Finished 🎀':early?'Starts '+short(c.start):ticked?'✓ Done today (tap to undo)':'☑ Complete day '+(n+1)}</button></section>`;
}
function challengesUI(){
 const l=chals(),act=l.filter(c=>!finished(c)),stat=(t,v,u)=>`<div class="card"><p class="mut">${t}</p><span class="big-num">${v}</span><p class="mut">${u}</p></div>`;
 return `<div class="tabs"><a href="#f-projects">My Projects</a><a class="on" href="#f-challenges">My Challenges</a></div><div class="statrow">${stat('Active',act.length,'challenges')}${stat('Days completed',l.reduce((a,c)=>a+count(c),0),'across everything')}${stat('Longest streak',Math.max(0,...l.map(longest)),'days')}${stat('Finished',l.length-act.length,'well done')}</div>
 <div class="head"><h2>My challenges</h2><button class="p" data-a="chnew">+ Create</button></div><div class="grid">${l.map(challengeCard).join('')||'<p class="mut">Choose one below to begin.</p>'}</div>
 <h2 style="margin:8px 0 12px">Choose a challenge</h2><div class="grid">${TEMPLATES.map((t,i)=>`<button class="tmpl" data-a="chnew" data-n="${i}"><span>${swatch(t[2],160,160)}</span><span><b>${t[0]}</b><br><small class="mut">${t[1]} days</small></span></button>`).join('')}</div>`;
}
function ring(p,label,size){return `<span class="ring" style="width:${size}px;height:${size}px;background:conic-gradient(var(--accent) ${Math.min(p,100)*3.6}deg,var(--soft) 0)"><span>${label}</span></span>`}
function glanceRings(){
 const d=dayK(),list=get('daily',DAILY),hab=list.filter(i=>d.checks[i.id]).length,
  tk=get('tasks',[]).filter(x=>x.done?x.doneOn===today():(!x.due||x.due<=today())),td=tk.filter(x=>x.done).length,
  pt=d.pri.filter(Boolean).length,pdn=d.pri.filter((p,i)=>p&&(d.prid||[])[i]).length,g=+look().goal||0,
  total=list.length+tk.length+pt,done=hab+td+pdn,pct=total?Math.round(done/total*100):0;
 const r=(icon,name,a,b,go)=>`<a class="mini-ring" href="#${go}">${ring(b?a/b*100:0,icon,46)}<b>${name}</b><small>${a}${b!==null?'/'+b:' min'}</small></a>`;
 return card('My day at a glance',`<div class="glance">${ring(pct,`<span class="big-num">${pct}%</span><br><small>of today</small>`,112)}<div class="rings">${r('☆','Priorities',pdn,pt,'today')}${r('☑','Tasks',td,tk.length,'tasks')}${r('⇄','Habits',hab,list.length,'f-wellness--b')}<span class="mini-ring">${ring(g?d.water/g*100:0,'💧',46)}<b>Water</b><small>${d.water}${g?'/'+g:''}</small></span>${r('⏱','Focus',d.focus||0,null,'focus')}</div></div><p class="mut" style="margin-top:8px;text-align:center">${done} of ${total} done today.</p>`,'<a href="#today">Open</a>','glance-card');
}
const PILLS=[['home','Home'],['today','Today'],['week','Weekly planner'],['month','Monthly calendar'],['year','Year overview'],['tasks','Tasks'],['focus','Focus timer'],['wheel','Life wheel'],['countdown','Countdowns']];
const ACTIONS=[['plan','☀︎ Plan today'],['task','☑ Task'],['event','🗓 Event'],['thought','⚡ Thought'],['expense','€ Expense'],['assign','📄 Assignment'],['journal','✎ Journal entry'],['goal','◎ Goal']];
function home(){
 const L=look(),h=new Date().getHours(),affs=get('affs',AFFS),doy=diff(today().slice(0,4)+'-01-01',today()),aff=affs[(doy+(cur.aff||0))%(affs.length||1)]||'Add your first affirmation below.';
 const all=layout();
 const peek=(fid,title,bid,label,date)=>card(title,rowsOf(bid).slice(0,5).map(r=>`<div class="row" style="justify-content:space-between"><span>${esc(r[label]||'Untitled')}</span><span class="mut">${esc(r[date]||'')}</span></div>`).join('')||'<p class="mut">Nothing added yet.</p>',`<a href="#f-${fid}">Open ›</a>`);
 return `<div class="pills">${PILLS.map(p=>`<a class="${p[0]==='home'?'on':''}" href="#${p[0]}">${p[1]}</a>`).join('')}<span style="flex:1"></span><button data-a="search" aria-label="Search">🔍</button><a href="#style" aria-label="Colours and settings">⚙︎</a></div>
 <div class="hello" ${L.hero?`style="background-image:linear-gradient(90deg,#fffe 35%,#fff6),url('${src(L.hero)}')"`:''}><div><h1><i>${h<12?'Good morning':h<17?'Good afternoon':'Good evening'},</i> ${esc(L.name)} 🎀</h1><p>Growing in grace, one day at a time.</p><p class="when">${esc(nice(today()))} &nbsp; <span data-now>${new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</span></p><button class="x" data-a="hero">📷 Cover photo</button></div></div>
 <div class="actions">${ACTIONS.map(a=>`<button data-a="quick" data-q="${a[0]}">${a[1]}</button>`).join('')}</div>
 ${homeSections()}`;
}
const LAND=[-73,-51,-74,-49,-71,-49,-72,-46,-69,-46,168,-46,-70,-44,-67,-44,170,-44,-71,-42,-68,-42,147,-42,173,-42,-72,-39,-69,-39,-65,-39,-62,-39,176,-39,-72,-37,-69,-37,-66,-37,-63,-37,-60,-37,-57,-37,141,-37,144,-37,147,-37,150,-37,-69,-34,-67,-34,-64,-34,-61,-34,-58,-34,-55,-34,21,-34,117,-34,140,-34,143,-34,146,-34,149,-34,-70,-32,-67,-32,-64,-32,-61,-32,-58,-32,-55,-32,-53,-32,21,-32,24,-32,27,-32,117,-32,120,-32,123,-32,126,-32,134,-32,137,-32,140,-32,143,-32,145,-32,148,-32,151,-32,-70,-30,-67,-30,-64,-30,-61,-30,-59,-30,-56,-30,-53,-30,-50,-30,19,-30,21,-30,24,-30,27,-30,30,-30,115,-30,118,-30,121,-30,124,-30,126,-30,129,-30,132,-30,135,-30,137,-30,140,-30,143,-30,146,-30,148,-30,151,-30,-69,-27,-67,-27,-64,-27,-61,-27,-59,-27,-56,-27,-53,-27,-50,-27,17,-27,20,-27,22,-27,25,-27,28,-27,30,-27,114,-27,117,-27,120,-27,122,-27,125,-27,128,-27,130,-27,133,-27,136,-27,138,-27,141,-27,144,-27,147,-27,149,-27,152,-27,-69,-25,-66,-25,-64,-25,-61,-25,-58,-25,-56,-25,-53,-25,-50,-25,-48,-25,16,-25,18,-25,21,-25,24,-25,26,-25,29,-25,32,-25,34,-25,45,-25,116,-25,119,-25,121,-25,124,-25,127,-25,129,-25,132,-25,135,-25,137,-25,140,-25,143,-25,145,-25,148,-25,150,-25,-68,-22,-66,-22,-63,-22,-61,-22,-58,-22,-55,-22,-53,-22,-50,-22,-48,-22,-45,-22,-42,-22,15,-22,17,-22,20,-22,22,-22,25,-22,28,-22,30,-22,33,-22,35,-22,46,-22,116,-22,119,-22,121,-22,124,-22,126,-22,129,-22,132,-22,134,-22,137,-22,139,-22,142,-22,144,-22,147,-22,150,-22,-68,-20,-65,-20,-63,-20,-60,-20,-57,-20,-55,-20,-52,-20,-50,-20,-47,-20,-45,-20,-42,-20,14,-20,17,-20,19,-20,22,-20,24,-20,27,-20,29,-20,32,-20,35,-20,45,-20,47,-20,121,-20,124,-20,126,-20,129,-20,132,-20,134,-20,137,-20,139,-20,142,-20,144,-20,147,-20,-69,-18,-67,-18,-64,-18,-62,-18,-59,-18,-57,-18,-54,-18,-52,-18,-49,-18,-47,-18,-44,-18,-42,-18,14,-18,16,-18,19,-18,21,-18,24,-18,26,-18,29,-18,32,-18,34,-18,37,-18,44,-18,47,-18,49,-18,125,-18,127,-18,130,-18,132,-18,135,-18,137,-18,140,-18,142,-18,145,-18,178,-18,-73,-15,-71,-15,-68,-15,-66,-15,-63,-15,-61,-15,-58,-15,-56,-15,-53,-15,-51,-15,-48,-15,-46,-15,-43,-15,-41,-15,14,-15,16,-15,19,-15,21,-15,24,-15,26,-15,29,-15,31,-15,34,-15,36,-15,39,-15,49,-15,126,-15,128,-15,131,-15,133,-15,143,-15,-77,-13,-74,-13,-72,-13,-69,-13,-67,-13,-64,-13,-62,-13,-59,-13,-57,-13,-54,-13,-52,-13,-50,-13,-47,-13,-45,-13,-42,-13,-40,-13,14,-13,17,-13,19,-13,22,-13,24,-13,27,-13,29,-13,32,-13,34,-13,37,-13,39,-13,49,-13,133,-13,135,-13,142,-13,-78,-10,-75,-10,-73,-10,-70,-10,-68,-10,-65,-10,-63,-10,-60,-10,-58,-10,-56,-10,-53,-10,-51,-10,-48,-10,-46,-10,-43,-10,-41,-10,-38,-10,15,-10,18,-10,20,-10,23,-10,25,-10,27,-10,30,-10,32,-10,35,-10,37,-10,40,-10,162,-10,-78,-8,-76,-8,-73,-8,-71,-8,-69,-8,-66,-8,-64,-8,-61,-8,-59,-8,-56,-8,-54,-8,-52,-8,-49,-8,-47,-8,-44,-8,-42,-8,-39,-8,-37,-8,14,-8,16,-8,19,-8,21,-8,24,-8,26,-8,28,-8,31,-8,33,-8,36,-8,38,-8,111,-8,113,-8,140,-8,142,-8,147,-8,159,-8,-79,-6,-76,-6,-74,-6,-71,-6,-69,-6,-67,-6,-64,-6,-62,-6,-59,-6,-57,-6,-55,-6,-52,-6,-50,-6,-47,-6,-45,-6,-43,-6,-40,-6,-38,-6,-35,-6,13,-6,15,-6,18,-6,20,-6,23,-6,25,-6,27,-6,30,-6,32,-6,35,-6,37,-6,105,-6,138,-6,141,-6,143,-6,146,-6,150,-6,-79,-3,-77,-3,-74,-3,-72,-3,-69,-3,-67,-3,-65,-3,-62,-3,-60,-3,-57,-3,-55,-3,-53,-3,-50,-3,-48,-3,-45,-3,-43,-3,-41,-3,12,-3,15,-3,17,-3,20,-3,22,-3,24,-3,27,-3,29,-3,32,-3,34,-3,36,-3,39,-3,104,-3,106,-3,116,-3,130,-3,135,-3,137,-3,140,-3,142,-3,152,-3,-79,-1,-77,-1,-74,-1,-72,-1,-70,-1,-67,-1,-65,-1,-62,-1,-60,-1,-58,-1,-55,-1,-53,-1,-50,-1,-48,-1,10,-1,12,-1,14,-1,17,-1,19,-1,22,-1,24,-1,26,-1,29,-1,31,-1,34,-1,36,-1,38,-1,41,-1,101,-1,103,-1,110,-1,113,-1,115,-1,120,-1,122,-1,132,-1,-77,2,-74,2,-72,2,-70,2,-67,2,-65,2,-62,2,-60,2,-58,2,-55,2,-53,2,-50,2,10,2,12,2,14,2,17,2,19,2,22,2,24,2,26,2,29,2,31,2,34,2,36,2,38,2,41,2,43,2,101,2,103,2,111,2,113,2,115,2,118,2,-77,4,-74,4,-72,4,-69,4,-67,4,-65,4,-62,4,-60,4,-57,4,-55,4,-52,4,10,4,12,4,15,4,17,4,20,4,22,4,24,4,27,4,29,4,32,4,34,4,37,4,39,4,41,4,44,4,46,4,97,4,101,4,116,4,-76,6,-74,6,-71,6,-69,6,-66,6,-64,6,-62,6,-59,6,-11,6,-9,6,-6,6,-4,6,-1,6,1,6,4,6,6,6,8,6,11,6,13,6,16,6,18,6,20,6,23,6,25,6,28,6,30,6,33,6,35,6,37,6,40,6,42,6,45,6,47,6,81,6,100,6,117,6,124,6,-83,9,-80,9,-78,9,-76,9,-73,9,-71,9,-68,9,-66,9,-63,9,-61,9,-12,9,-10,9,-8,9,-5,9,-3,9,0,9,2,9,5,9,7,9,9,9,12,9,14,9,17,9,19,9,22,9,24,9,26,9,29,9,31,9,34,9,36,9,39,9,41,9,43,9,46,9,48,9,77,9,99,9,126,9,-85,11,-72,11,-70,11,-14,11,-11,11,-9,11,-6,11,-4,11,-1,11,1,11,3,11,6,11,8,11,11,11,13,11,16,11,18,11,21,11,23,11,26,11,28,11,30,11,33,11,35,11,38,11,40,11,43,11,50,11,77,11,79,11,99,11,104,11,106,11,-89,14,-86,14,-84,14,-15,14,-12,14,-10,14,-7,14,-5,14,-2,14,0,14,3,14,5,14,8,14,10,14,13,14,15,14,18,14,20,14,22,14,25,14,27,14,30,14,32,14,35,14,37,14,40,14,45,14,47,14,77,14,79,14,99,14,101,14,104,14,106,14,109,14,124,14,-93,16,-90,16,-15,16,-13,16,-10,16,-8,16,-5,16,-3,16,0,16,2,16,5,16,7,16,10,16,12,16,15,16,17,16,20,16,22,16,25,16,27,16,30,16,32,16,35,16,37,16,45,16,47,16,50,16,52,16,75,16,77,16,80,16,95,16,100,16,102,16,105,16,107,16,-102,18,-99,18,-97,18,-91,18,-89,18,-74,18,-71,18,-69,18,-66,18,-16,18,-13,18,-11,18,-8,18,-5,18,-3,18,0,18,2,18,5,18,7,18,10,18,12,18,15,18,17,18,20,18,22,18,25,18,27,18,30,18,32,18,35,18,38,18,43,18,45,18,48,18,50,18,53,18,55,18,75,18,78,18,81,18,83,18,96,18,98,18,101,18,103,18,106,18,121,18,-103,21,-100,21,-98,21,-90,21,-88,21,-77,21,-16,21,-13,21,-11,21,-8,21,-5,21,-3,21,0,21,2,21,5,21,7,21,10,21,13,21,15,21,18,21,20,21,23,21,25,21,28,21,31,21,33,21,36,21,41,21,43,21,46,21,48,21,51,21,54,21,56,21,74,21,77,21,79,21,82,21,84,21,87,21,95,21,97,21,100,21,102,21,105,21,110,21,-109,23,-104,23,-102,23,-99,23,-15,23,-13,23,-10,23,-8,23,-5,23,-2,23,0,23,3,23,5,23,8,23,11,23,13,23,16,23,18,23,21,23,24,23,26,23,29,23,32,23,34,23,39,23,42,23,45,23,47,23,50,23,52,23,55,23,58,23,71,23,73,23,76,23,79,23,81,23,84,23,86,23,89,23,92,23,94,23,97,23,99,23,102,23,105,23,107,23,110,23,112,23,115,23,120,23,-108,26,-105,26,-103,26,-100,26,-98,26,-12,26,-10,26,-7,26,-4,26,-2,26,1,26,4,26,6,26,9,26,12,26,14,26,17,26,20,26,22,26,25,26,28,26,30,26,33,26,38,26,41,26,44,26,46,26,49,26,52,26,60,26,62,26,65,26,67,26,70,26,73,26,75,26,78,26,81,26,83,26,86,26,89,26,91,26,94,26,97,26,99,26,102,26,105,26,107,26,110,26,113,26,115,26,118,26,-109,28,-107,28,-104,28,-101,28,-98,28,-82,28,-11,28,-9,28,-6,28,-3,28,-1,28,2,28,5,28,8,28,10,28,13,28,16,28,18,28,21,28,24,28,27,28,29,28,32,28,37,28,40,28,43,28,46,28,48,28,54,28,56,28,59,28,62,28,65,28,67,28,70,28,73,28,76,28,78,28,81,28,84,28,86,28,89,28,92,28,95,28,97,28,100,28,103,28,105,28,108,28,111,28,114,28,116,28,119,28,-116,30,-110,30,-108,30,-105,30,-102,30,-99,30,-97,30,-94,30,-91,30,-88,30,-85,30,-83,30,-7,30,-5,30,-2,30,1,30,4,30,6,30,9,30,12,30,15,30,18,30,20,30,23,30,26,30,29,30,31,30,34,30,37,30,40,30,43,30,45,30,48,30,51,30,54,30,57,30,59,30,62,30,65,30,68,30,70,30,73,30,76,30,79,30,82,30,84,30,87,30,90,30,93,30,95,30,98,30,101,30,104,30,107,30,109,30,112,30,115,30,118,30,121,30,-117,33,-114,33,-111,33,-109,33,-106,33,-103,33,-100,33,-97,33,-94,33,-91,33,-89,33,-86,33,-83,33,-80,33,-9,33,-6,33,-3,33,0,33,3,33,6,33,8,33,11,33,37,33,40,33,43,33,46,33,48,33,51,33,54,33,57,33,60,33,63,33,66,33,68,33,71,33,74,33,77,33,80,33,83,33,86,33,88,33,91,33,94,33,97,33,100,33,103,33,106,33,108,33,111,33,114,33,117,33,120,33,131,33,-118,35,-115,35,-112,35,-110,35,-107,35,-104,35,-101,35,-98,35,-95,35,-92,35,-89,35,-86,35,-83,35,-80,35,-77,35,-4,35,-1,35,2,35,5,35,8,35,26,35,37,35,40,35,43,35,46,35,49,35,52,35,55,35,58,35,61,35,64,35,67,35,70,35,73,35,76,35,78,35,81,35,84,35,87,35,90,35,93,35,96,35,99,35,102,35,105,35,108,35,111,35,114,35,117,35,128,35,134,35,137,35,140,35,-122,38,-119,38,-116,38,-113,38,-110,38,-107,38,-104,38,-101,38,-98,38,-95,38,-92,38,-89,38,-86,38,-83,38,-80,38,-77,38,-7,38,-4,38,-1,38,14,38,23,38,29,38,32,38,35,38,38,38,41,38,44,38,47,38,56,38,59,38,62,38,65,38,68,38,71,38,74,38,77,38,81,38,84,38,87,38,90,38,93,38,96,38,99,38,102,38,105,38,108,38,111,38,114,38,117,38,129,38,-124,40,-120,40,-117,40,-114,40,-111,40,-108,40,-105,40,-102,40,-99,40,-95,40,-92,40,-89,40,-86,40,-83,40,-80,40,-77,40,-8,40,-5,40,-1,40,21,40,24,40,30,40,33,40,36,40,39,40,42,40,46,40,49,40,55,40,58,40,61,40,64,40,68,40,71,40,74,40,77,40,80,40,83,40,86,40,89,40,93,40,96,40,99,40,102,40,105,40,108,40,111,40,114,40,118,40,124,40,127,40,-121,42,-118,42,-115,42,-112,42,-108,42,-105,42,-102,42,-99,42,-95,42,-92,42,-89,42,-86,42,-82,42,-79,42,-76,42,-73,42,-8,42,-4,42,-1,42,2,42,12,42,22,42,25,42,44,42,48,42,54,42,57,42,61,42,64,42,67,42,70,42,74,42,77,42,80,42,83,42,87,42,90,42,93,42,96,42,100,42,103,42,106,42,109,42,113,42,116,42,119,42,122,42,126,42,129,42,-123,45,-119,45,-116,45,-112,45,-109,45,-106,45,-102,45,-99,45,-95,45,-92,45,-89,45,-85,45,-82,45,-79,45,-75,45,-72,45,-68,45,-65,45,-1,45,3,45,6,45,9,45,16,45,20,45,23,45,26,45,40,45,43,45,47,45,53,45,57,45,60,45,64,45,67,45,70,45,74,45,77,45,80,45,84,45,87,45,91,45,94,45,97,45,101,45,104,45,107,45,111,45,114,45,118,45,121,45,124,45,128,45,131,45,135,45,-123,47,-120,47,-116,47,-113,47,-109,47,-106,47,-102,47,-99,47,-95,47,-92,47,-88,47,-85,47,-81,47,-78,47,-74,47,-67,47,-53,47,0,47,4,47,7,47,11,47,14,47,18,47,21,47,25,47,28,47,32,47,35,47,43,47,46,47,50,47,53,47,57,47,60,47,64,47,67,47,71,47,74,47,78,47,81,47,85,47,88,47,92,47,96,47,99,47,103,47,106,47,110,47,113,47,117,47,120,47,124,47,127,47,131,47,134,47,138,47,-121,50,-117,50,-113,50,-110,50,-106,50,-102,50,-99,50,-95,50,-91,50,-87,50,-84,50,-80,50,-76,50,-73,50,-69,50,-58,50,1,50,5,50,9,50,13,50,16,50,20,50,24,50,27,50,31,50,35,50,38,50,42,50,46,50,50,50,53,50,57,50,61,50,64,50,68,50,72,50,76,50,79,50,83,50,87,50,90,50,94,50,98,50,101,50,105,50,109,50,113,50,116,50,120,50,124,50,127,50,131,50,135,50,138,50,142,50,-125,52,-122,52,-118,52,-114,52,-110,52,-106,52,-102,52,-98,52,-94,52,-90,52,-86,52,-83,52,-79,52,-75,52,-71,52,-67,52,-63,52,-59,52,-8,52,-5,52,-1,52,7,52,11,52,15,52,19,52,23,52,27,52,31,52,34,52,38,52,42,52,46,52,50,52,54,52,58,52,62,52,66,52,69,52,73,52,77,52,81,52,85,52,89,52,93,52,97,52,101,52,105,52,108,52,112,52,116,52,120,52,124,52,128,52,132,52,136,52,140,52,-126,54,-122,54,-118,54,-114,54,-110,54,-106,54,-102,54,-98,54,-93,54,-89,54,-85,54,-77,54,-73,54,-69,54,-65,54,-60,54,-7,54,-3,54,10,54,18,54,22,54,26,54,30,54,34,54,39,54,43,54,47,54,51,54,55,54,59,54,63,54,67,54,71,54,76,54,80,54,84,54,88,54,92,54,96,54,100,54,104,54,109,54,113,54,117,54,121,54,125,54,129,54,133,54,158,54,-158,57,-132,57,-127,57,-123,57,-119,57,-114,57,-110,57,-105,57,-101,57,-97,57,-92,57,-75,57,-70,57,-66,57,-62,57,-5,57,8,57,13,57,22,57,26,57,30,57,35,57,39,57,44,57,48,57,52,57,57,57,61,57,65,57,70,57,74,57,79,57,83,57,87,57,92,57,96,57,101,57,105,57,109,57,114,57,118,57,122,57,127,57,131,57,136,57,157,57,162,57,-161,59,-157,59,-138,59,-133,59,-128,59,-124,59,-119,59,-114,59,-110,59,-105,59,-100,59,-96,59,-77,59,-72,59,7,59,12,59,17,59,26,59,31,59,36,59,40,59,45,59,50,59,54,59,59,59,64,59,68,59,73,59,78,59,82,59,87,59,92,59,97,59,101,59,106,59,111,59,115,59,120,59,125,59,129,59,134,59,139,59,143,59,148,59,153,59,162,59,-165,62,-160,62,-155,62,-150,62,-145,62,-140,62,-135,62,-130,62,-124,62,-119,62,-114,62,-109,62,-104,62,-99,62,-94,62,-74,62,-49,62,-44,62,7,62,12,62,17,62,22,62,27,62,32,62,37,62,42,62,47,62,52,62,57,62,62,62,67,62,72,62,77,62,82,62,87,62,92,62,98,62,103,62,108,62,113,62,118,62,123,62,128,62,133,62,138,62,143,62,148,62,153,62,168,62,173,62,-158,64,-153,64,-147,64,-142,64,-136,64,-131,64,-125,64,-120,64,-114,64,-109,64,-103,64,-98,64,-92,64,-71,64,-49,64,-43,64,-21,64,12,64,17,64,28,64,34,64,39,64,44,64,50,64,55,64,61,64,66,64,72,64,77,64,83,64,88,64,94,64,99,64,105,64,110,64,116,64,121,64,127,64,132,64,138,64,143,64,148,64,154,64,159,64,165,64,170,64,176,64,-168,66,-162,66,-156,66,-150,66,-144,66,-138,66,-132,66,-126,66,-120,66,-114,66,-108,66,-102,66,-96,66,-90,66,-84,66,-78,66,-72,66,-66,66,-60,66,-54,66,-48,66,-42,66,-36,66,-30,66,-24,66,-18,66,-12,66,-6,66,0,66,6,66,12,66,36,66,42,66,72,66,-173,69,-167,69,-160,69,-153,69,-147,69,-140,69,-134,69,-127,69,-120,69,-114,69,-107,69,-100,69,-94,69,-87,69,-80,69,-74,69,-67,69,-61,69,-54,69,-47,69,-41,69,-34,69,-27,69,-21,69,-14,69,-7,69,-1,69,6,69,12,69,39,69,46,69,52,69,-180,71,-113,71,-106,71,-83,71,-76,71,-46,71,-39,71,-31,71,-24,71,-9,71,-1,71,6,71,14,71,21,71,29,71,36,71,43,71,51,71,58,71,66,71,73,71,81,71,88,71,96,71,103,71,110,71,118,71,125,71,133,71,140,71,148,71,-120,74,-95,74,-86,74,-78,74,-52,74,-44,74,-35,74,-27,74,84,74,92,74,101,74,109,74,118,74,143,74,-120,76,-101,76,-91,76,-51,76,-41,76,-31,76,-21,76,98,76,108,76,-96,78,-85,78,-73,78,-61,78,-49,78,-37,78,-25,78,23,78];
const GEO={paris:[2.35,48.86],france:[2.35,46.6],switzerland:[8.23,46.8],zurich:[8.54,47.37],geneva:[6.14,46.2],rome:[12.5,41.9],italy:[12.57,42.8],london:[-.13,51.5],berlin:[13.4,52.52],germany:[10.4,51.1],spain:[-3.7,40.4],barcelona:[2.17,41.39],greece:[23.7,37.98],santorini:[25.43,36.39],turkey:[29,41],istanbul:[29,41],dubai:[55.27,25.2],'new york':[-74,40.7],lagos:[3.38,6.52],abuja:[7.49,9.06],nigeria:[8,9],ghana:[-.19,5.6],kenya:[36.8,-1.3],'south africa':[18.4,-33.9],'cape town':[18.4,-33.9],morocco:[-8,31.6],maldives:[73.5,4.2],japan:[139.7,35.7],bali:[115.2,-8.4],canada:[-79.4,43.7],amsterdam:[4.9,52.37],vienna:[16.37,48.21],prague:[14.42,50.08],lisbon:[-9.14,38.72]};
const geo=p=>{const s=String(p).toLowerCase();const k=Object.keys(GEO).find(k=>s.includes(k));return k&&GEO[k]};
const trip=(id,place,x)=>Object.assign({id,place,title:'',from:'',to:'',note:'',photo:'',budget:'',saved:'',been:false,list:['Passport / ID','Visa check','Flights','Stay','Travel insurance','Budget','Outfits','Itinerary'].map((t,i)=>({id:'c'+i,t,d:false}))},x);
function tripsDef(){const old=S['b-tr-list'];return old?old.filter(r=>r.Place).map(r=>trip(r.id,r.Place,{from:r.From||'',to:r.To||'',note:r.Notes||'',budget:r['Budget €']||'',been:r.Status==='Visited'})):[trip('paris','Paris'),trip('swiss','Switzerland'),trip('rome','Rome'),trip('home','Home 💖')]}
const trips=()=>get('trips',tripsDef());
const tripEnd=t=>t.to||t.from;
const upcoming=()=>trips().filter(t=>!t.been&&t.from&&tripEnd(t)>=today()).sort((a,b)=>a.from.localeCompare(b.from));
const short=d=>pd(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const range=t=>t.from?short(t.from)+(t.to&&t.to!==t.from?' to '+short(t.to)+' · '+(diff(t.from,t.to)+1)+' days':''):'No dates yet';
const art=t=>t.photo?img(t.photo,t.place):`<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice"><rect width="200" height="250" fill="var(--soft)"/><circle cx="40" cy="55" r="20" fill="#e3b06a"/><path d="M0 160L65 85l45 55 35-40 55 65v85H0Z" fill="var(--accent)" opacity=".35"/><path d="M0 185q60-35 120 0t80-5v70H0Z" fill="var(--accent)" opacity=".75"/></svg>`;
function countdown(from){const ms=Math.max(0,pd(from)-Date.now()),v=[[Math.floor(ms/864e5),'days',365],[Math.floor(ms/36e5)%24,'hours',24],[Math.floor(ms/6e4)%60,'minutes',60],[Math.floor(ms/1e3)%60,'seconds',60]];return v.map(([n,l,max])=>ring(Math.min(n/max*100,100),`<b>${n}</b><br><small>${l}</small>`,70)).join('')}
function travelPage(){
 const up=upcoming(),next=up[0],all=trips(),bucket=all.filter(t=>!t.been&&!t.from),past=all.filter(t=>t.been||(t.from&&tripEnd(t)<today()));
 const ready=next?next.list.filter(x=>x.d).length:0,pct=next&&next.list.length?Math.round(ready/next.list.length*100):0;
 const tc=t=>`<div class="trip"><button class="pic" data-a="tripopen" data-id="${t.id}">${art(t)}<span class="badge">${t.been?'Visited':t.from&&t.from>=today()?cap(inDays(t.from)):t.from?'Past':'Dreaming'}</span><span class="name">${esc(t.place)}<small>${esc(t.title)}</small></span></button><b>${esc(range(t))}</b>${t.note?`<p class="mut">${esc(t.note)}</p>`:''}${+t.budget?`<div class="bar"><i style="width:${Math.min((+t.saved||0)/t.budget,1)*100}%"></i></div><p class="mut">€${esc(t.saved||0)} of €${esc(t.budget)}</p>`:''}</div>`;
 const shelf=(title,l,empty,btn)=>`<div class="head"><h2>${title}</h2>${btn||''}</div>${l.length?`<div class="trips">${l.map(tc).join('')}</div>`:`<p class="mut" style="margin-bottom:18px">${empty}</p>`}`;
 const been=all.filter(t=>t.been);
 return head('My Travels','Where you are going, and where you have been.')+`<div class="duo">${next?`<section class="nextstop">${art(next)}<div class="over"><i>Next stop</i><button data-a="tripopen" data-id="${next.id}" aria-label="Edit trip">⋯</button><div style="flex:1"></div><h2>${esc(next.place)}</h2><p>${esc(range(next))}</p><div class="glass" data-count="${next.from}">${countdown(next.from)}</div><div class="glass">${ring(pct,pct,56)}<span style="flex:1"><b>Trip preparation</b><br><small>${ready} of ${next.list.length} things ready</small></span><button class="p" data-a="tripprep" data-id="${next.id}">Open planner</button></div></div></section>`:`<section class="nextstop">${art({place:''})}<div class="over"><i>Next stop</i><div style="flex:1"></div><h2>Where to?</h2><p>Tap a dream place below and add dates to start your countdown.</p></div></section>`}
 <section class="card" style="text-align:center"><canvas id="globe" width="600" height="600" aria-label="Globe showing my travel places"></canvas><p class="mut"><span class="dot" style="background:var(--accent)"></span> Been &nbsp; <span class="dot" style="background:#c89a4a"></span> Planned or dreaming</p><button class="x" data-a="spin">${cur.still?'Spin':'Pause'}</button></section></div>
 ${shelf('Upcoming trips',up,'Add dates to a place to see it here.','<button class="p" data-a="tripopen">+ New trip</button>')}
 <div class="card" style="margin-bottom:18px"><div class="grid" style="margin:0"><div><h3>Where I am going</h3>${up.map(t=>`<div class="row"><span>✈︎</span><span style="flex:1">${esc(t.title||t.place)}<br><small class="mut">${short(t.from)}</small></span><b>${esc(t.place)}</b></div>`).join('')||'<p class="mut">No dates yet.</p>'}</div><div><h3>Where I have been</h3><span class="big-num">${been.length}</span> places<p>${been.map(t=>`<span class="pill">${esc(t.place)}</span> `).join('')}</p></div></div></div>
 ${shelf('Travel bucket list',bucket,'Places you dream about go here.','<button data-a="tripopen">+ Add a place</button>')}${shelf('Past travels',past,'Your memories will gather here.')}`;
}
const cap=s=>s[0].toUpperCase()+s.slice(1);
function tripForm(id){
 const t=trips().find(x=>x.id===id),n=t||trip(uid(),'');
 modal(t?'Edit trip':'New trip',[['place','Place',n.place],['title','Trip name',n.title],['from','From',n.from,null,'date'],['to','To',n.to,null,'date'],['budget','Budget €',n.budget,null,'number'],['saved','Saved so far €',n.saved,null,'number'],['note','A little note',n.note],['been','I have been here',n.been?'Yes':'No',['No','Yes']]],
 v=>{if(!v.place.trim())return false;if(v.to&&v.from&&v.to<v.from){toast('The end date is before the start date.');return false}upd('trips',tripsDef(),l=>{const x={...v,been:v.been==='Yes'};if(t)Object.assign(byId(l,id),x);else l.push({...n,...x})})},
 t?[['Add or change photo',()=>pick(a=>{close();upd('trips',tripsDef(),l=>byId(l,id).photo=a)})],['Checklist',()=>prepForm(id)],['Delete trip',()=>sure('Delete '+t.place+'?',()=>upd('trips',tripsDef(),l=>del(l,id)))]]:[]);
}
function prepForm(id){
 const t=trips().find(x=>x.id===id);
 modal('Getting ready for '+t.place,[],null,[...t.list.map(x=>[(x.d?'✅ ':'⬜ ')+x.t,()=>{upd('trips',tripsDef(),l=>{const c=byId(byId(l,id).list,x.id);c.d=!c.d});render();prepForm(id)}]),['+ Add item',()=>modal('Add to checklist',[['t','Item','']],v=>{if(!v.t.trim())return false;upd('trips',tripsDef(),l=>byId(l,id).list.push({id:uid(),t:v.t,d:false}));render();prepForm(id);return false})]]);
}
let spin=10;
function globe(){
 const c=$('#globe');if(!c)return;const g=c.getContext('2d'),R=270,rad=Math.PI/180,tilt=25*rad,acc=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
 const P=(lon,lat)=>{const l=(lon-spin)*rad,f=lat*rad,x=Math.cos(f)*Math.sin(l),y=Math.cos(tilt)*Math.sin(f)-Math.sin(tilt)*Math.cos(f)*Math.cos(l),z=Math.sin(tilt)*Math.sin(f)+Math.cos(tilt)*Math.cos(f)*Math.cos(l);return[300+R*x,300-R*y,z]};
 const dot=(x,y,r,col)=>{g.beginPath();g.arc(x,y,r,0,7);g.fillStyle=col;g.fill()};
 g.clearRect(0,0,600,600);dot(300,300,R,'#fffafb');g.strokeStyle='#c89a4a';g.lineWidth=2;g.stroke();
 g.globalAlpha=.35;for(let i=0;i<LAND.length;i+=2){const[x,y,z]=P(LAND[i],LAND[i+1]);if(z>0)dot(x,y,2+2*z,acc)}g.globalAlpha=1;
 trips().forEach(t=>{const q=geo(t.place);if(!q)return;const[x,y,z]=P(...q);if(z>0){dot(x,y,11,'#fff');dot(x,y,7,t.been?acc:'#c89a4a')}});
}
function quick(q){
 const t=today(),addRow=(bid,o,msg)=>{if(!findBlock(bid))return toast('That section was removed, so there is nowhere to save this.');bupd(bid,l=>l.push({id:uid(),...o}));toast(msg)};
 if(q==='plan'){location.hash='today';return}
 if(q==='event')return eventForm({},t);
 const forms={task:['New task',[['t','What needs doing?',''],['d','Due','',null,'date']],v=>upd('tasks',[],l=>l.push({id:uid(),t:v.t,due:v.d,done:false}))],
  assign:['New assignment',[['t','Assignment',''],['d','Due','',null,'date']],v=>upd('tasks',[],l=>l.push({id:uid(),t:'📄 '+v.t,due:v.d,done:false}))],
  thought:['Catch a thought',[['t','Your thought','']],v=>setDay(x=>x.note=(x.note?x.note+'\n':'')+v.t)],
  expense:['New expense',[['t','What was it?',''],['a','Amount €','',null,'number'],['c','Category','Other',['Rent','Groceries','Shopping','Transport','Beauty','Health','Fun','Giving','Business','Other']]],v=>addRow('fi-tx',{Date:t,What:v.t,Category:v.c,Type:'Expense','Amount €':v.a},'Expense saved')],
  journal:['Journal entry',[['t','Title',''],['b','Dear diary','']],v=>addRow('we-jour',{Date:t,Title:v.t,'Dear diary':v.b},'Saved in your journal')],
  goal:['New goal',[['t','Goal','']],v=>addRow('vb-goals',{t:v.t,p:0},'Added to your Vision Board')]};
 const[title,fields,save]=forms[q];
 modal(title,fields,v=>{if(!v.t.trim())return false;save(v)});
 if(q==='expense')$('#modal input[name=a]').step='any';
}
function todayPage(){return head('Today',esc(nice(today())))+`<div class="grid">${prioCard()}${glanceCard()}${dailyCard()}${todoCard()}${meetCard()}${waterCard()}${feelCard()}${timerCard()}</div>`}
const sunday=d=>addD(d,-d.getDay());
function viewBar(){return `<span class="seg"><button class="${cur.view!=='hours'?'p':''}" data-a="view" data-v="book">📖 Book</button><button class="${cur.view==='hours'?'p':''}" data-a="view" data-v="hours">🕐 Hours</button></span> <button data-a="ics">⤓ Save calendar</button>`}
function ics(){
 const t=x=>String(x).replace(/\\/g,'\\\\').replace(/[,;]/g,'\\$&').replace(/\n/g,' '),n=d=>d.replace(/-/g,''),tm=x=>x.replace(':','')+'00';
 const F={daily:'DAILY',weekly:'WEEKLY',monthly:'MONTHLY',yearly:'YEARLY'},stamp=new Date().toISOString().replace(/[-:]|\.\d+/g,'');
 const out=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Emilia//Planner 2027//EN'];
 events().forEach(e=>{out.push('BEGIN:VEVENT','UID:'+e.id+'@emilia-planner','DTSTAMP:'+stamp,'SUMMARY:'+t(e.title));
  if(e.start){const end=e.end&&e.end>e.start?e.end:e.start;out.push('DTSTART:'+n(e.date)+'T'+tm(e.start),'DTEND:'+n(e.date)+'T'+tm(end))}else out.push('DTSTART;VALUE=DATE:'+n(e.date));
  if(F[e.repeat])out.push('RRULE:FREQ='+F[e.repeat]);
  (e.skip||[]).forEach(d=>out.push(e.start?'EXDATE:'+n(d)+'T'+tm(e.start):'EXDATE;VALUE=DATE:'+n(d)));
  out.push('END:VEVENT')});
 out.push('END:VCALENDAR');return out.join('\r\n')+'\r\n';
}
function saveCalendar(){
 const data=ics(),filename='emilia-2027-calendar.ics';
 if(downloads){downloads.save({filename,data}).then(()=>toast('Calendar file saved 💗')).catch(e=>toast(e.code==='declined'?'Download cancelled.':'Could not save here. Try the planner in a browser on a computer.'));return}
 if(mode!=='local'){toast('Saving a file is not available in this view.');return}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/calendar'}));a.download=filename;a.click();
}
function timeGrid(ds,px){
 const H0=5,H1=24,mins=t=>{const[a,b]=t.split(':').map(Number);return a*60+b};
 let h=`<div class="week" style="grid-template-columns:38px repeat(${ds.length},minmax(0,1fr))"><div></div>${ds.map(d=>`<div class="dh ${d===today()?'today':''}">${DAYS[pd(d).getDay()].toUpperCase()}<b>${pd(d).getDate()}</b></div>`).join('')}<div class="hl">All day</div>${ds.map(d=>`<div class="allday" data-a="newev" data-d="${d}">${onDay(d).filter(e=>!e.start).map(e=>chip(e,d)).join('')}</div>`).join('')}<div>${[...Array(H1-H0)].map((_,i)=>`<div class="hl" style="height:${px}px">${(H0+i)%12||12} ${H0+i<12?'am':'pm'}</div>`).join('')}</div>`;
 ds.forEach(d=>{let ends=[];const place=onDay(d).filter(e=>e.start).map(e=>{const a=mins(e.start),z=Math.max(e.end?mins(e.end):a+30,a+30);let l=ends.findIndex(x=>x<=a);if(l<0)l=ends.length;ends[l]=z;return[e,a,z,l]});const n=ends.length||1,now=new Date(),nm=now.getHours()*60+now.getMinutes();
  h+=`<div class="col" data-a="newev" data-d="${d}" style="height:${(H1-H0)*px}px;background:repeating-linear-gradient(var(--line) 0 1px,transparent 1px ${px}px)">${place.map(([e,a,z,l])=>chip({...e,start:''},d).replace('style="',`title="${esc(e.start+' '+e.title)}" style="top:${Math.max(0,(a-H0*60)/60*px)}px;height:${(z-a)/60*px-1}px;left:${l/n*100}%;width:${100/n}%;`)).join('')}${d===today()&&nm>=H0*60?`<span class="nowline" style="top:${(nm-H0*60)/60*px}px"></span>`:''}</div>`});
 return h+'</div>';
}
function weekPage(){
 if(cur.view!=='hours')return bookPage();
 const n=addD(new Date(),cur.week*7),s=addD(n,-n.getDay()),ds=[...Array(7)].map((_,i)=>iso(addD(s,i)));
 const h=`<div style="min-width:640px">${timeGrid(ds,44)}</div>`;
 return head('Weekly planner','Tap an empty spot to add, or an entry to edit.',viewBar()+` <button class="p" data-a="newev" data-d="${today()}">+ Event</button>`)+`<p style="margin-bottom:10px">${nav('week',pd(ds[0]).toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' to '+pd(ds[6]).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))} <button data-a="thisweek">This week</button></p><div class="card scroll">${h}</div>`;
}
function yearPage(){const y=cur.year||2027;return head('Year overview','Tap a month to open it.',nav('year',y))+`<div class="grid">${MONTHS.map((n,m)=>{let s='<div class="mini">'+DAYS.map(d=>`<span class="mut">${d[0]}</span>`).join('')+'<span></span>'.repeat(new Date(y,m,1).getDay());for(let i=1;i<=new Date(y,m+1,0).getDate();i++){const d=y+'-'+pad(m+1)+'-'+pad(i);s+=`<span class="${onDay(d).some(e=>e.repeat!=='daily')?'has':''}">${i}</span>`}return card(n,s+'</div>',`<button class="x" data-a="gomonth" data-y="${y}" data-m="${m}">Open ›</button>`)}).join('')}</div>`}
function tasksPage(){const t=get('tasks',[]);const open=t.filter(x=>!x.done).sort((a,b)=>(a.due||'9').localeCompare(b.due||'9')),done=t.filter(x=>x.done);return head('Tasks',`${open.length} open · ${done.length} done`)+`<div class="grid">${card('To do',open.map(taskRow).join('')+addForm('task','Add a task'),'','wide')}${card('Done',done.map(taskRow).join('')||'<p class="mut">Finished tasks land here.</p>','','wide')}</div>`}
function folderPage(id,tab){
 const ex=(EXTRA[id]||[]).find(x=>x[0]===tab),fo=layout().find(x=>x.id===id);
 if(ex&&fo)return head(esc(fo.icon)+' '+esc(fo.name),'Everything here saves as you type.')+`<div class="tabs">${fo.tabs.map(x=>`<a href="#f-${id}--${x.id}">${esc(x.name)}</a>`).join('')}${extraTabs(id,tab)}</div><div class="grid">${ex[2]()}</div>`;
 if(id==='trips'){const f=layout().find(x=>x.id===id);if(f){const t=f.tabs[0];cur.f=id;cur.t=t.id;return travelPage()+`<h2 style="margin:8px 0 12px">Packing and planning</h2><div class="grid">${t.blocks.filter(b=>!['tr-list','tr-count'].includes(b.id)).map(blockHTML).join('')}</div><button class="p" data-a="addblock">+ Add a section</button> <button data-a="editfolder" data-id="trips">✎ Edit folder</button>`}}
 const f=layout().find(x=>x.id===id);if(!f)return home();
 const t=f.tabs.find(x=>x.id===tab)||f.tabs[0];cur.f=f.id;cur.t=t.id;
 if(f.id==='challenges')return head('My Challenges','Small promises to yourself, kept every day.')+challengesUI()+(t.blocks.length?`<div class="grid">${t.blocks.map(blockHTML).join('')}</div>`:'');
 return head(esc(f.icon)+' '+esc(f.name),'Everything here saves as you type.',`<button data-a="editfolder" data-id="${f.id}">✎ Edit folder</button>`)+
 `<div class="tabs">${f.tabs.length>1||EXTRA[f.id]?f.tabs.map(x=>`<a class="${x===t?'on':''}" href="#f-${f.id}--${x.id}">${esc(x.name)}</a>`).join(''):''}${extraTabs(f.id)}<button data-a="addtab">+ Tab${f.id==='edu'?' / subject':''}</button>${f.tabs.length>1||f.id==='edu'?'<button class="x" data-a="edittab">Edit tab</button>':''}</div>
 ${t.blocks.some(b=>b.type==='goals')?scoreBar(f.id==='goals'?goalScore():score(t.blocks.filter(b=>b.type==='goals').flatMap(bdata)),'My goal score'):''}<div class="grid">${t.blocks.map(blockHTML).join('')}</div><button class="p" data-a="addblock">+ Add a section</button>`;
}
function stylePage(){const L=look();return head('Colours and settings')+`<div class="grid">${card('Theme',`<div class="themes">${Object.entries(THEMES).map(([n,c])=>`<button class="${L.theme===n?'on':''}" data-a="theme" data-n="${n}"><span><i style="background:${c[0]};flex:1.4"></i><i style="background:${c[2]}"></i><i style="background:${c[3]}"></i><i style="background:${c[1]}"></i></span>${n}</button>`).join('')}</div>`,'','wide')}
 ${card('Left menu colour',`<div class="circles">${SWATCHES.map(c=>`<button data-a="side" data-c="${c}" class="${L.side===c?'on':''}" style="background:${c}" aria-label="Menu colour ${c}"></button>`).join('')}</div><label class="mut">Or any colour you like<br><input type="color" class="sw" data-i="look" data-id="side" value="${L.side||(THEMES[L.theme]||THEMES['Blush pink'])[0]}"></label>`)}
 ${card('About me',`<label class="mut">My name<input data-i="look" data-id="name" value="${esc(L.name)}"></label>`)}
 ${card('Backup',`<p class="mut">Download a copy of your words and lists now and then. The downloaded copy includes photos in its backup; the online one keeps photos with your planner.</p><div class="add"><button data-a="export">Download backup</button><button data-a="import">Restore a backup</button></div><input type="file" id="restore" accept=".json,application/json" hidden>`)}</div>`}

/* ---------- shell ---------- */
const GROUPS=['Faith & growth','Education','Finances','Career & business','Wellness','My life','Lifestyle'];
const HQ=[['home','🏠 Home'],['today','☀️ Today'],['week','🗓 Weekly planner'],['month','📅 Monthly calendar'],['year','▦ Year overview'],['tasks','☑ Tasks'],['focus','⏱ Focus timer'],['wheel','🎡 Life wheel'],['countdown','🎀 Countdowns']];
function route(){return (location.hash.slice(1)||'home')}
function sidebar(){
 const r=route(),all=layout(),L=look();
 const link=(h,t)=>`<a href="#${h}" class="${r===h||r.startsWith(h+'--')?'on':''}">${t}</a>`;
 const grp=(n,links,open)=>`<details ${open?'open':''}><summary>${n}</summary><nav>${links}</nav></details>`;
 const groups=[...new Set([...GROUPS,...all.map(f=>f.group)])];
 $('#side').innerHTML=`<div class="brand">${esc(L.name)}</div><div class="sub">My personal digital headquarters · 2027</div>`+grp('My headquarters',HQ.map(x=>link(x[0],x[1])).join(''),HQ.some(x=>x[0]===r))+groups.map(g=>{const fs=all.filter(f=>f.group===g);return fs.length?grp(esc(g),fs.map(f=>link('f-'+f.id,esc(f.icon+' '+f.name))+(EXTRA[f.id]||[]).map(x=>link('f-'+f.id+'--'+x[0],'&nbsp;&nbsp;↳ '+x[1])).join('')).join(''),fs.some(f=>r.startsWith('f-'+f.id))):''}).join('')+`<nav style="margin-top:14px">${link('style','⚙️ Colours and settings')}<a href="#search" data-a="search">🔍 Search</a></nav>`;
}
const DOCK=[['home','⌂','Home'],['f-goals','◎','Goals'],['f-edu','🎓︎','Studies'],['f-money','€','Money'],['f-wellness','♡','Wellness'],['f-love','📖︎','Life'],['f-trips','✈︎','Lifestyle']];
function dock(){const r=route();$('#dock').innerHTML=DOCK.map(x=>`<a href="#${x[0]}" class="${r===x[0]||r.startsWith(x[0]+'--')?'on':''}"><span>${x[1]}</span>${x[2]}</a>`).join('')}
function theme(){const L=look(),c=THEMES[L.theme]||THEMES['Blush pink'],s=document.documentElement.style;const side=L.side||c[0];s.setProperty('--side',side);s.setProperty('--sidefg',lum(side)>.6?'#3d1a2a':'#fff');['accent','bg','soft','line'].forEach((n,i)=>s.setProperty('--'+n,c[i+1]))}
function render(){
 if(mode==='loading')return;
 theme();sidebar();dock();
 const r=route();let h;
 if(r.startsWith('f-')){const[f,t]=r.slice(2).split('--');h=folderPage(f,t)}
 else h=({...PAGES,today:todayPage,week:weekPage,month:monthPage,year:yearPage,tasks:tasksPage,style:stylePage,focus:()=>head('Focus timer','One thing at a time.')+`<div class="grid">${timerCard()}${prioCard()}</div>`}[r]||home)();
 const warn=mode==='readonly'?'<div class="card" style="margin-bottom:12px">⚠️ Your saved planner could not be reached, so changes will not be kept. Please reload.</div>':mode==='local'?'<div class="card" style="margin-bottom:12px">Your downloaded copy saves in this browser on this device. Back it up now and then in Colours and settings.</div>':'';
 bell();
 const y=scrollY;$('#view').innerHTML=warn+h;scrollTo(0,y);globe();
}
addEventListener('hashchange',()=>{if(route()==='search')return;$('#side').classList.remove('open');render();scrollTo(0,0)});

/* ---------- dialogs ---------- */
let onSubmit=null,onExtra={};
function modal(title,fields,submit,extras){
 onSubmit=submit;onExtra={};
 $('#modal').innerHTML=`<form class="card" data-f="modal"><h3>${esc(title)}</h3>${fields.map(f=>`<label>${esc(f[1])}${f[3]?`<select name="${f[0]}">${f[3].map(o=>`<option value="${esc(o)}" ${o===f[2]?'selected':''}>${esc(o)}</option>`).join('')}</select>`:`<input name="${f[0]}" type="${f[4]||'text'}" value="${esc(f[2])}">`}</label>`).join('')}<div class="add" style="flex-wrap:wrap">${submit?'<button class="p">Save</button>':''}<button type="button" data-a="close">Close</button>${(extras||[]).map((e,i)=>{onExtra[i]=e[1];return `<button type="button" data-a="extra" data-n="${i}">${esc(e[0])}</button>`}).join('')}</div></form>`;
 $('#modal').hidden=false;const i=$('#modal input');if(i)i.focus();
}
const close=()=>{$('#modal').hidden=true;$('#modal').innerHTML=''};
const sure=(msg,yes)=>modal(msg,[],null,[['Yes, delete',()=>{close();yes();render()}]]);
function editLayout(f){const L=clone(layout());f(L);set('layout',L);set('v4',1);set('v5',1);render()}
const curTab=L=>L.find(f=>f.id===cur.f).tabs.find(t=>t.id===cur.t);
const move=(a,i,n)=>{const j=i+n;if(j>=0&&j<a.length)[a[i],a[j]]=[a[j],a[i]]};
function eventForm(e,d){
 const isNew=!e.id;
 modal(isNew?'Add to my calendar':'Edit event',[['title','Title',e.title||''],['date','Date',e.date||d,null,'date'],['start','Starts (leave empty for all day)',e.start||'',null,'time'],['end','Ends',e.end||'',null,'time'],['type','Type',e.type||'Other',Object.keys(TYPES)],['repeat','Repeats',e.repeat||'none',['none','daily','weekly','monthly','yearly']]],
 v=>{if(!v.title.trim()||!v.date){toast('Add a title and a date.');return false}const l=clone(events());if(isNew)l.push({id:uid(),...v});else Object.assign(l.find(x=>x.id===e.id),v);set('events',l)},
 isNew?[]:[...(e.repeat!=='none'?[['Delete this day only',()=>{const l=clone(events()),x=l.find(x=>x.id===e.id);(x.skip=x.skip||[]).push(d);set('events',l);close();render()}]]:[]),[e.repeat!=='none'?'Delete all':'Delete',()=>{set('events',events().filter(x=>x.id!==e.id));close();render()}]]);
}
let toastT;function toast(m){$('#toast').textContent=m;clearTimeout(toastT);toastT=setTimeout(()=>$('#toast').textContent='',5000)}
function chime(){try{const a=new(window.AudioContext||window.webkitAudioContext)();[660,880].forEach((f,i)=>{const o=a.createOscillator(),g=a.createGain();o.frequency.value=f;g.gain.value=.08;o.connect(g);g.connect(a.destination);o.start(a.currentTime+i*.25);o.stop(a.currentTime+i*.25+.22)})}catch(e){}}

/* ---------- actions ---------- */
function upd(key,def,f){const l=clone(get(key,def));f(l);set(key,l)}
const bupd=(id,f)=>{const b=findBlock(id),l=clone(bdata(b));f(l,b);set('b-'+id,l)};
const kupd=(k,f)=>{const b=findBlock(k.slice(2));let l=get(k,null);if(l===null){if(b&&b.w==='outfits')l=OUTFITS.map((o,i)=>({id:'o'+i,n:o[0],t:o[1],c:o.slice(2),a:''}));else if(b&&b.w==='palette')l=PALS.map((p,i)=>({id:'p'+i,n:p[0],c:p.slice(1)}));else l=b&&b.type!=='widget'?bdata(b):[]}l=clone(l);f(l);set(k,l)};
const byId=(l,id)=>l.find(x=>x.id===id);
const del=(l,id)=>l.splice(l.findIndex(x=>x.id===id),1);
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-a]');
 if(!el){if(!ev.target.closest('aside,#burger'))$('#side').classList.remove('open');return}
 const d=el.dataset,a=d.a;
 if(a==='newev'&&ev.target.closest('.ev'))return;
 if(a!=='burger'&&a!=='search'&&mode==='loading')return;
 switch(a){
  case'burger':$('#side').classList.toggle('open');return;
  case'close':close();return;
  case'extra':onExtra[d.n]();return;
  case'search':ev.preventDefault();search();return;
  case'water':setDay(x=>x.water=Math.max(0,x.water+ +d.n));break;
  case'mood':setDay(x=>x.mood=x.mood===d.m?'':d.m);break;
  case'deldaily':upd('daily',DAILY,l=>del(l,d.id));break;
  case'deltask':upd('tasks',[],l=>del(l,d.id));break;
  case'delaff':upd('affs',AFFS,l=>l.splice(+d.id,1));break;
  case'delfood':setDay(x=>x.food.splice(+d.id,1));break;
  case'delitem':kupd(d.k,l=>del(l,d.id));break;
  case'untick':kupd(d.k,l=>l.forEach(i=>i.d=false));break;
  case'addrow':bupd(d.b,(l,b)=>{const r={id:uid()};b.cols.forEach(c=>r[colName(c)]=colName(c)==='Date'?today():'');l.push(r)});break;
  case'delrow':sure('Delete this row?',()=>bupd(d.b,l=>del(l,d.id)));return;
  case'shift':if(d.k==='bible'){const st=get('bible',{start:'2027-01-01',done:{}});const n=cur.bible||Math.min(365,Math.max(1,diff(st.start,today())+1));cur.bible=Math.min(365,Math.max(1,n+ +d.n))}else if(d.k==='year')cur.year=(cur.year||2027)+ +d.n;else cur[d.k]+=+d.n;break;
  case'thisweek':cur.week=0;break;
  case'gomonth':cur.month=(+d.y-new Date().getFullYear())*12+(+d.m-new Date().getMonth());location.hash='month';return;
  case'pm':cur.pm=+d.m;break;
  case'level':set(d.k,d.l);break;
  case'newev':eventForm({type:d.type},d.d);return;
  case'ev':{const e=events().find(x=>x.id===d.id);if(e)eventForm(e,d.d);return}
  case'tstart':if(timer.end){timer.left=tleft();timer.end=0}else{if(!timer.left)timer.left=timer.len*60;timer.end=Date.now()+timer.left*1000}break;
  case'treset':timer.end=0;timer.left=timer.len*60;break;
  case'addph':pick(id=>upd(d.k,[],l=>l.push({id:uid(),a:id,c:''})));return;
  case'delph':sure('Remove this photo?',()=>{const p=byId(get(d.k,[]),d.id);upd(d.k,[],l=>del(l,d.id));if(p&&assets)assets.delete(p.a).catch(()=>{})});return;
  case'slot':pick(id=>upd(d.k,{t:'',a:'',d:false},v=>v.a=id));return;
  case'delslot':sure('Remove this cover?',()=>upd(d.k,{t:'',a:'',d:false},v=>v.a=''));return;
  case'fitph':pick(id=>kupd(d.k,l=>byId(l,d.id).a=id));return;
  case'hero':pick(id=>set('look',{...look(),hero:id}));return;
  case'theme':set('look',{...look(),theme:d.n,side:''});break;
  case'export':backup();return;
  case'import':$('#restore').click();return;
  case'quick':quick(d.q);return;
  case'view':cur.view=d.v;break;
  case'ics':saveCalendar();return;
  case'mark':cur.week=Math.round((sunday(new Date(2027,+d.m,4))-sunday(new Date(new Date().setHours(0,0,0,0))))/6048e5);break;
  case'th':cur.th=+d.m;break;
  case'verse':cur.vs=(cur.vs||0)+1;break;
  case'thadd':{const m=clone(themeOf(+d.m));m[d.k].push({id:uid(),t:'',d:false});set('theme-'+d.m,m)}break;
  case'side':set('look',{...look(),side:d.c});break;
  case'tripopen':tripForm(d.id);return;
  case'tripprep':prepForm(d.id);return;
  case'spin':cur.still=!cur.still;break;
  case'another':cur.aff=(cur.aff||0)+1;break;
  case'chnew':{const t=TEMPLATES[d.n]||['',30,'pinkleo'];modal('Start a challenge',[['n','Name',t[0]],['d','How many days',t[1],null,'number'],['s','Start date',today(),null,'date']],v=>{const days=Math.round(+v.d);if(!v.n.trim()||!v.s||!(days>0&&days<=366)){toast('Add a name, a start date and 1 to 366 days.');return false}set('challenges',[...chals(),{id:uid(),name:v.n.trim(),days,start:v.s,tex:t[2],done:{}}])});return}
  case'chtick':upd('challenges',CHAL0,l=>{const c=byId(l,d.id);if(c.done[today()])delete c.done[today()];else c.done[today()]=1});break;
  case'chdel':sure('Delete this challenge?',()=>upd('challenges',CHAL0,l=>del(l,d.id)));return;
  case'arrange':arrange();return;
  case'editfolder':folderForm(d.id);return;
  case'addtab':modal('New tab or subject',[['n','Name','']],v=>{if(!v.n.trim())return false;const id='t'+uid();editLayout(L=>L.find(f=>f.id===cur.f).tabs.push({id,name:v.n,blocks:[{id:'n'+uid(),type:'table',title:'Study / task plan',wide:1,cols:['Date:date','What','Done:check']},{id:'n'+uid(),type:'goals',title:'Goals'},{id:'n'+uid(),type:'note',title:'Notes'}]}));location.hash='f-'+cur.f+'--'+id});return;
  case'edittab':{const t=curTab(layout());modal('Edit tab',[['n','Name',t.name]],v=>{editLayout(L=>curTab(L).name=v.n||t.name)},layout().find(f=>f.id===cur.f).tabs.length>1?[['Delete tab',()=>sure('Delete this tab and its sections?',()=>{editLayout(L=>del(L.find(f=>f.id===cur.f).tabs,cur.t));location.hash='f-'+cur.f})]]:[]);return}
  case'addblock':{const kinds={'Checklist':'check','Table / tracker':'table','Notes':'note','Goals with progress':'goals','Photo board':'gallery'};modal('Add a section',[['n','Section name',''],['k','Kind','Checklist',Object.keys(kinds)],['c','Table columns (for a table), separated by commas','Date, What, Notes']],v=>{const type=kinds[v.k],b={id:'n'+uid(),type,title:v.n.trim()||v.k};if(type==='table'){b.cols=cols(v.c);b.wide=1}editLayout(L=>curTab(L).blocks.push(b))});return}
  case'editblock':{const b=findBlock(d.b),i=curTab(layout()).blocks.findIndex(x=>x.id===b.id);const fields=[['n','Section name',b.title]];if(b.type==='table')fields.push(['c','Columns, separated by commas',b.cols.map(colName).join(', ')]);
   const mv=n=>()=>{close();editLayout(L=>move(curTab(L).blocks,i,n))};
   modal('Edit section',fields,v=>{editLayout(L=>{const x=curTab(L).blocks[i];x.title=v.n||x.title;if(b.type==='table'){const next=cols(v.c,x.cols);if(next.length)x.cols=next}})},[['Move up',mv(-1)],['Move down',mv(1)],['Delete section',()=>sure('Delete “'+b.title+'”?',()=>editLayout(L=>curTab(L).blocks.splice(i,1)))]]);return}
  default:return;
 }
 render();
});
function cols(s,old){return s.split(',').map(x=>x.replace(/:/g,'').trim()).filter(Boolean).map(n=>(old||[]).find(c=>colName(c)===n)||(/date|deadline/i.test(n)?n+':date':n))}
const TEX=['pinkleo','zebra','croc','croco2','black','rose','pink','dalm','deer','fawn','leopard','quilt','gingham','tweed','heart','satin','sage','coral'];
function folderForm(id){
 const f=layout().find(x=>x.id===id)||{name:'',icon:'💗',tex:'pink',group:'My life',big:false},isNew=!f.id;
 const extras=isNew?[]:[['Use my photo as cover',()=>pick(a=>{close();editLayout(L=>byId(L,id).cover=a)})],...(f.cover?[['Remove my photo',()=>{close();editLayout(L=>delete byId(L,id).cover)}]]:[]),['Move earlier',()=>{close();editLayout(L=>move(L,L.findIndex(x=>x.id===id),-1))}],['Move later',()=>{close();editLayout(L=>move(L,L.findIndex(x=>x.id===id),1))}],['Delete folder',()=>sure('Delete “'+f.name+'” and all its sections?',()=>{editLayout(L=>del(L,id));location.hash='home'})]];
 modal(isNew?'New folder':'Edit folder',[['name','Name',f.name],['icon','Icon (any emoji)',f.icon],['tex','Folder design',f.tex,TEX],['group','Menu group',f.group,GROUPS],['size','Size',f.big?'Large':'Small',['Small','Large']]],
 v=>{if(!v.name.trim())return false;const p={name:v.name,icon:v.icon,tex:v.tex,group:v.group,big:v.size==='Large'};editLayout(L=>{if(isNew)L.push({id:'n'+uid(),...p,tabs:[{id:'a',name:'Main',blocks:[]}]});else{const x=byId(L,id);if(x.tex!==p.tex)delete x.cover;Object.assign(x,p)}})},extras);
}
function arrange(){modal('Arrange and customize',[],null,[['+ New folder',()=>folderForm()],...layout().map(f=>[f.icon+' '+f.name,()=>folderForm(f.id)])])}
function search(){
 modal('Search my planner',[['q','Type a word, then press Save to search','']],v=>{const q=v.q.trim().toLowerCase();if(!q)return false;const hits=[];
  for(const f of layout())for(const t of f.tabs)for(const b of t.blocks)if(b.type!=='widget'){const txt=JSON.stringify(bdata(b))+' '+b.title;if(txt.toLowerCase().includes(q))hits.push([f.name+' › '+b.title,()=>{close();location.hash='f-'+f.id+'--'+t.id}])}
  events().filter(e=>e.title.toLowerCase().includes(q)).forEach(e=>hits.push(['📅 '+e.title+' · '+e.date,()=>eventForm(e,e.date)]));
  if(get('tasks',[]).some(x=>x.t.toLowerCase().includes(q)))hits.push(['☑ Found in Tasks',()=>{close();location.hash='tasks'}]);
  modal(hits.length?'Results for “'+q+'”':'Nothing found for “'+q+'”',[],null,hits);return false});
}
document.addEventListener('submit',ev=>{
 ev.preventDefault();const f=ev.target,kind=f.dataset.f,v=Object.fromEntries(new FormData(f));
 if(kind==='modal'){if(onSubmit&&onSubmit(v)!==false){close();render()}return}
 const t=(v.t||'').trim();if(!t)return;const k=f.dataset.id;
 if(kind==='daily')upd('daily',DAILY,l=>l.push({id:uid(),t}));
 if(kind==='task')upd('tasks',[],l=>l.push({id:uid(),t,due:'',done:false}));
 if(kind==='aff')upd('affs',AFFS,l=>l.push(t));
 if(kind==='food')setDay(x=>x.food.push({n:t,k:v.k}));
 if(kind==='item')kupd(k,l=>l.push({id:uid(),t,d:false}));
 if(kind==='goal')kupd(k,l=>l.push({id:uid(),t,p:0}));
 if(kind==='sav')kupd(k,l=>l.push({id:uid(),t,s:'',g:''}));
 if(kind==='outfit')kupd(k,l=>l.push({id:uid(),n:t,t:'',c:['#c2623f','#c19a6b','#f8f0df'],a:''}));
 render();
});
document.addEventListener('change',ev=>{if(ev.target.id==='restore'&&ev.target.files[0])restore(ev.target.files[0])});
/* typing saves without redrawing */
document.addEventListener('input',ev=>{
 const e=ev.target,d=e.dataset,i=d.i;if(!i)return;const v=e.type==='checkbox'?e.checked:e.value;
 if(i==='daily')upd('daily',DAILY,l=>byId(l,d.id).t=v);
 if(i==='task')upd('tasks',[],l=>byId(l,d.id).t=v);
 if(i==='due')upd('tasks',[],l=>byId(l,d.id).due=v);
 if(i==='pri')setDay(x=>x.pri[+d.id]=v);
 const tu=f=>{const m=clone(themeOf(+d.m));f(m);set('theme-'+d.m,m)};
 if(i==='th')tu(m=>byId(m[d.k],d.id).t=v);
 if(i==='thn')tu(m=>m.name=v);
 if(i==='thnotes')tu(m=>m.notes=v);
 if(i==='daynote')setDay(x=>x.note=v);
 if(i==='raw')set(d.k,v);
 if(i==='item')kupd(d.k,l=>byId(l,d.id).t=v);
 if(i==='pct'){kupd(d.k,l=>byId(l,d.id).p=+v);const p=e.parentNode.querySelector('[data-pct]');if(p)p.textContent=v+'%'}
 if(i==='cell')bupd(d.b,l=>byId(l,d.id)[d.col]=v);
 if(i==='cap')upd(d.k,[],l=>byId(l,d.id).c=v);
 if(i==='slot')upd(d.k,{t:'',a:'',d:false},x=>x.t=v);
 if(i==='sav'||i==='fit')kupd(d.k,l=>byId(l,d.id)[d.col]=v);
 if(i==='pal')kupd(d.k,l=>byId(l,d.id).n=v);
 if(i==='swatch')kupd(d.k,l=>byId(l,d.id).c[+d.n]=v);
 if(i==='look'){set('look',{...look(),[d.id]:v});if(d.id==='side')theme();if(d.id==='remind'){lastWater=Date.now();toast(+v?'Water reminders are on while your planner is open 💧':'Water reminders are off.')}}
 if(i==='bstart'&&v)set('bible',{...get('bible',{done:{}}),start:v});
 if(i==='tlen'&&+v>0){timer.len=+v;timer.left=v*60;timer.end=0;const c=$('[data-clock]');if(c)c.textContent=fmt(timer.left)}
});
/* redraw totals and charts once a field is finished */
document.addEventListener('change',ev=>{
 const e=ev.target,d=e.dataset,c=d.c;
 if(c){
  if(c==='th'){const m=clone(themeOf(+d.m));byId(m[d.k],d.id).d=e.checked;set('theme-'+d.m,m)}
  if(c==='pri')setDay(x=>{x.prid=x.prid||[];x.prid[d.id]=e.checked});
  if(c==='daily')setDay(x=>x.checks[d.id]=e.checked);
  if(c==='habit')setDay(x=>x.checks[d.id]=e.checked,d.d);
  if(c==='task')upd('tasks',[],l=>{const t=byId(l,d.id);t.done=e.checked;t.doneOn=e.checked?today():''});
  if(c==='item')kupd(d.k,l=>byId(l,d.id).d=e.checked);
  if(c==='goal')kupd(d.k,l=>byId(l,d.id).p=e.checked?100:0);
  if(c==='slot')upd(d.k,{t:'',a:'',d:false},x=>x.d=e.checked);
  if(c==='bible')upd('bible',{start:'2027-01-01',done:{}},x=>{if(e.checked)x.done[d.id]=1;else delete x.done[d.id]});
  render();return;
 }
 if(d.r||d.i==='pct'||d.i==='bstart'||(d.i==='cell'&&e.tagName!=='TEXTAREA'&&findBlock(d.b).chart)||(d.i==='cell'&&/^fi-/.test(d.b)))setTimeout(()=>{if(!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)||document.activeElement===e)render()},50);
});

/* ---------- bible plan: 1189 chapters across 365 days ---------- */
const BOOKS='Genesis 50,Exodus 40,Leviticus 27,Numbers 36,Deuteronomy 34,Joshua 24,Judges 21,Ruth 4,1 Samuel 31,2 Samuel 24,1 Kings 22,2 Kings 25,1 Chronicles 29,2 Chronicles 36,Ezra 10,Nehemiah 13,Esther 10,Job 42,Psalms 150,Proverbs 31,Ecclesiastes 12,Song of Songs 8,Isaiah 66,Jeremiah 52,Lamentations 5,Ezekiel 48,Daniel 12,Hosea 14,Joel 3,Amos 9,Obadiah 1,Jonah 4,Micah 7,Nahum 3,Habakkuk 3,Zephaniah 3,Haggai 2,Zechariah 14,Malachi 4,Matthew 28,Mark 16,Luke 24,John 21,Acts 28,Romans 16,1 Corinthians 16,2 Corinthians 13,Galatians 6,Ephesians 6,Philippians 4,Colossians 4,1 Thessalonians 5,2 Thessalonians 3,1 Timothy 6,2 Timothy 4,Titus 3,Philemon 1,Hebrews 13,James 5,1 Peter 5,2 Peter 3,1 John 5,2 John 1,3 John 1,Jude 1,Revelation 22'.split(',').map(s=>{const i=s.lastIndexOf(' ');return[s.slice(0,i),+s.slice(i+1)]});
const CH=BOOKS.flatMap(([b,n])=>[...Array(n)].map((_,i)=>[b,i+1]));
function reading(n){const p=CH.slice(Math.floor((n-1)*CH.length/365),Math.floor(n*CH.length/365)),g=[];p.forEach(([b,c])=>{const l=g[g.length-1];if(l&&l[0]===b)l[2]=c;else g.push([b,c,c])});return g.map(([b,a,z])=>b+' '+(a===z?a:a+'–'+z)).join(', ')}

/* ---------- clocks ---------- */
setInterval(()=>{const c=$('[data-count]');if(c)c.innerHTML=countdown(c.dataset.count)},1000);
setInterval(()=>{if(!$('#globe')||cur.still||document.hidden||matchMedia('(prefers-reduced-motion:reduce)').matches)return;spin=(spin+.5)%360;globe()},60);
let lastWater=Date.now(),lastDay=today();
setInterval(()=>{
 if(timer.end){const l=tleft(),c=$('[data-clock]');if(c)c.textContent=fmt(l);if(!l){timer.end=0;timer.left=timer.len*60;setDay(x=>x.focus=(x.focus||0)+timer.len);chime();toast('Focus session complete. Well done 🎀');render()}}
 const nw=$('[data-now]');if(nw)nw.textContent=new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 if(mode!=='loading'){const m=+look().remind;if(m&&Date.now()-lastWater>=m*60000){lastWater=Date.now();chime();toast('Time for a glass of water, pretty girl 💧')}
  if(today()!==lastDay&&!/INPUT|TEXTAREA/.test(document.activeElement.tagName)){lastDay=today();render()}}
},1000);
/* ---------- update 5: menu, trackers, wheel, reminders ---------- */
document.title="Emilia's 2027 Planner";
document.head.insertAdjacentHTML('beforeend',`<style>
aside{position:fixed!important;left:-260px!important;transition:left .2s;top:0}aside.open{left:0!important;box-shadow:0 0 40px #0006}
#burger{display:flex!important;position:fixed;top:12px;left:12px;z-index:19;width:42px;height:42px;align-items:center;justify-content:center;font-size:20px;padding:0;border-radius:14px;box-shadow:0 4px 12px #7a2a4a30}
#bell{position:fixed;top:12px;right:12px;z-index:19;width:42px;height:42px;padding:0;border-radius:14px;box-shadow:0 4px 12px #7a2a4a30}#bell b{position:absolute;top:-6px;right:-6px;background:var(--accent);color:#fff;border-radius:10px;font-size:11px;min-width:19px;padding:1px 4px}
main{padding-top:66px!important}#dock{left:50%!important}
#notif{position:fixed;top:0;bottom:0;right:0;width:min(340px,92%);background:var(--bg);z-index:40;padding:16px;overflow:auto;box-shadow:0 0 40px #0006}#notif[hidden]{display:none}
.trio{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:14px;margin-bottom:14px;align-items:stretch}.trio>.card{margin:0}
.flor{padding:0;overflow:hidden;display:flex;flex-direction:column}.flor .art{height:150px;position:relative}.flor .art svg{width:100%;height:100%;display:block}.flor .art button{position:absolute;top:10px;right:10px;border-radius:20px;border:0;background:#fffd}.flor .txt{padding:16px;flex:1}.flor p.say{font:italic 20px/1.35 'Playfair Display',serif;margin-bottom:10px}
.tm{width:150px;height:150px;border-radius:50%;border:8px solid var(--soft);background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;margin:0 auto 12px;cursor:pointer}.mins{display:flex;gap:8px;justify-content:center;margin-bottom:8px}.mins button{border-radius:30px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);background:#fff;border:1px solid var(--line);border-radius:18px;overflow:hidden;margin-bottom:14px}.tiles a{padding:13px 15px;text-decoration:none;color:var(--ink);box-shadow:0 0 0 .5px var(--line);font-size:12px}.tiles b{display:block;font:30px 'Playfair Display',serif;font-weight:400}.tiles small{color:var(--mut)}@media(max-width:620px){.tiles{grid-template-columns:1fr 1fr}}
.count{display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}.count .n{font:34px 'Playfair Display',serif;color:var(--accent);min-width:64px;text-align:center}
.stepper{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0}.stepper button{width:46px;height:46px;border-radius:50%;font-size:18px;padding:0}
.wheelwrap{display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start}.wheelwrap svg{width:min(100%,340px);margin:0 auto;display:block}.areas{flex:1;min-width:min(100%,280px)}.area{display:flex;gap:8px;align-items:center;padding:6px 10px;border:1px solid var(--line);border-radius:14px;margin-bottom:6px;background:#fff}.area input{border:0;background:transparent}.area button{width:32px;height:32px;border-radius:50%;padding:0;flex:none}
.bars{display:flex;gap:4px;align-items:flex-end;height:150px}.bars>div{flex:1;display:flex;gap:1px;align-items:flex-end;justify-content:center;height:100%}.bars i{width:28%;border-radius:4px 4px 0 0;display:block}.lbls{display:flex;gap:4px;font-size:10px;color:var(--mut)}.lbls span{flex:1;text-align:center}
.score{display:flex;gap:14px;align-items:center;margin-bottom:14px}
</style>`);
$('#burger').textContent='☰';$('#burger').setAttribute('aria-label','Open menu');
document.body.insertAdjacentHTML('beforeend','<button id="bell" data-x="bell" aria-label="Notifications">🔔</button><div id="notif" hidden></div>');

const money=v=>'€'+(+v||0).toLocaleString('en-GB',{maximumFractionDigits:2});
const monthTx=(pre,type)=>rowsOf('fi-tx').filter(r=>(r.Date||'').startsWith(pre)&&r.Type===type).reduce((a,r)=>a+(+r['Amount €']||0),0);

/* affirmation card */
function petals(){let s='';const r=rnd(7);for(let i=0;i<26;i++){const x=(i%7)*46+r()*30+8,y=Math.floor(i/7)*40+r()*22+10,k=6+r()*6;s+=`<g transform="translate(${x} ${y}) rotate(${r()*70})"><path d="M0 0q4 ${k*2} ${k} ${k*2.6}" stroke="#a8657a" fill="none"/><ellipse cx="${k}" cy="${k*1.8}" rx="${k*.7}" ry="${k*.3}" fill="#b58a92"/>${[0,72,144,216,288].map(a=>`<ellipse rx="${k*.45}" ry="${k*.75}" cy="${-k*.6}" fill="var(--accent)" transform="rotate(${a})"/>`).join('')}<circle r="${k*.3}" fill="#f6d9a8"/></g>`}return `<svg viewBox="0 0 330 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="330" height="160" fill="var(--soft)"/>${s}</svg>`}
function affCard(){
 const affs=get('affs',AFFS),doy=diff(today().slice(0,4)+'-01-01',today()),aff=affs[(doy+(cur.aff||0))%(affs.length||1)]||'Write your first affirmation.';
 return `<section class="card flor"><div class="art">${petals()}<button data-x="affedit" aria-label="Edit affirmations">•••</button></div><div class="txt"><p class="say">${esc(aff)}</p><button class="x" data-a="another">Another ♡</button>${cur.affEdit?affs.map((a,i)=>`<div class="row"><span style="flex:1">${esc(a)}</span><button class="x" data-a="delaff" data-id="${i}" aria-label="Delete">×</button></div>`).join('')+addForm('aff','Write a sweet one'):''}</div></section>`;
}
function timerCard(){
 const d=dayK();return card('Focus timer',`<div style="text-align:center"><div class="tm" data-a="tstart" role="button" tabindex="0"><span class="big-num" data-clock>${fmt(tleft())}</span><span class="mut">${timer.end?'Tap to pause':'Tap to start'}</span></div><div class="mins">${[15,25,45,60].map(m=>`<button class="${timer.len===m?'p':''}" data-x="len" data-n="${m}">${m}</button>`).join('')}</div><p class="mut">${d.focus||0} focused minutes today</p><button class="x" data-a="treset">Reset</button></div>`,'<a href="#focus" class="mut">Open</a>');
}
function prioCard(){const d=dayK();return card('Top priorities',d.pri.map((p,i)=>`<div class="row"><input type="checkbox" data-c="pri" data-id="${i}" ${(d.prid||[])[i]?'checked':''} aria-label="Priority done"><input value="${esc(p)}" data-i="pri" data-id="${i}" placeholder="What matters most?" aria-label="Priority ${i+1}"></div>`).join('')+'<button class="x" data-x="addpri">+ Add another priority</button>')}

/* what I have done */
function tiles(){
 const d=dayK(),list=get('daily',DAILY),tk=get('tasks',[]).filter(x=>x.done?x.doneOn===today():(!x.due||x.due<=today())),hob=rowsOf('hb-list'),pre=today().slice(0,7),saved=get('b-fi-save',[]).reduce((a,g)=>a+(+g.s||0),0);
 const t=(go,n,v,s)=>`<a href="#${go}">${n}<b>${v}</b><small>${s}</small></a>`;
 return `<div class="tiles">${t('today','Priorities done',d.pri.filter((p,i)=>p&&(d.prid||[])[i]).length+' of '+d.pri.filter(Boolean).length,'today')}${t('tasks','Tasks done',tk.filter(x=>x.done).length+' of '+tk.length,'today')}${t('month','On the calendar',onDay(today()).length,'today')}${t('f-money','Spent this month',money(monthTx(pre,'Expense')),money(monthTx(pre,'Income'))+' came in')}${t('today','Habits',list.filter(i=>d.checks[i.id]).length+' of '+list.length,'today')}${t('f-hobby','Hobbies',hob.filter(i=>i.d).length+' of '+hob.length,'tried')}${t('f-money','Saved so far',money(saved),money(monthTx(pre,'Savings'))+' put away this month')}${t('f-goals','Goal score',goalScore().pct+'%',goalScore().done+' of '+goalScore().total+' complete')}</div>`;
}

/* goals score */
const goalBlocks=()=>layout().flatMap(f=>f.tabs.flatMap(t=>t.blocks)).filter(b=>b.type==='goals');
function score(list){const done=list.filter(g=>+g.p>=100).length;return{done,total:list.length,pct:list.length?Math.round(done/list.length*100):0}}
function goalScore(){const seen={};goalBlocks().forEach(b=>seen[b.id]=bdata(b));return score(Object.values(seen).flat())}
const scoreBar=(s,label)=>`<div class="score card">${ring(s.pct,s.pct+'%',76)}<div><h3>${label}</h3><p class="mut">${s.done} of ${s.total} goals complete</p></div></div>`;

/* countdowns */
const COUNTS=[{id:'liora',t:'Liora Africa launch',d:'2027-01-06',y:false},{id:'bday',t:'My birthday',d:'',y:true}];
function nextDate(c){if(!c.y||!c.d||c.d>=today())return c.d;const y=new Date().getFullYear();let n=y+c.d.slice(4);if(n<today())n=(y+1)+c.d.slice(4);return n}
function countCard(){return card('Countdown to…',get('countdowns',COUNTS).map(c=>{const d=nextDate(c),n=d?diff(today(),d):null;return `<div class="count"><span class="n">${n===null?'♡':n===0?'🎉':Math.abs(n)}</span><span style="flex:1;min-width:0"><input value="${esc(c.t)}" data-xi="cdt" data-id="${c.id}" aria-label="Name"><input type="date" value="${esc(c.d)}" data-xi="cdd" data-id="${c.id}" aria-label="Date"><small class="mut">${n===null?'Pick the date':n===0?'Today!':n>0?'days to go':'days ago'}${c.y?' · every year':''}</small></span><button class="x" data-x="cddel" data-id="${c.id}" aria-label="Delete">×</button></div>`}).join('')+'<form class="add" data-xf="cd"><input name="t" placeholder="Count down to…" aria-label="Count down to"><button class="p">Add</button></form>')}

/* sleep */
function hoursSlept(bed,wake){if(!bed||!wake)return null;const m=s=>+s.slice(0,2)*60+ +s.slice(3);return Math.round(((m(wake)-m(bed)+1440)%1440)/6)/10}
function sleepCard(){
 const s=dayK().sleep||{},h=hoursSlept(s.bed,s.wake),p=h===null?0:Math.min(h/10,1),word=h===null?'Tell me when you slept':h<6?'Poor · be gentle today':h<7?'Almost there':h<=8?'Great, goal met ✨':'Extra rest';
 const a=Math.PI*(1-p),x=100+80*Math.cos(a),y=100-80*Math.sin(a),week=[...Array(7)].map((_,i)=>iso(addD(new Date(),i-6)));
 return card('🌙 Sleep counter',`<div style="text-align:center"><p class="mut">Goal: 7 to 8 hours</p><svg viewBox="0 0 200 118" style="width:100%;max-width:260px"><path d="M20 100A80 80 0 0 1 180 100" fill="none" stroke="var(--soft)" stroke-width="16" stroke-linecap="round"/>${p?`<path d="M20 100A80 80 0 0 1 ${x} ${y}" fill="none" stroke="var(--accent)" stroke-width="16" stroke-linecap="round"/>`:''}<text x="100" y="80" text-anchor="middle" font-size="30" fill="var(--accent)" font-family="Playfair Display,serif">${h===null?'zzz':h+' h'}</text><g transform="translate(100 104)"><circle r="12" fill="#ffe3a8"/><path d="M-6 -2q2 3 4 0M2 -2q2 3 4 0M-3 4q3 3 6 0" fill="none" stroke="#4a2233" stroke-width="1.3" stroke-linecap="round"/></g></svg><p><b>${word}</b></p><div style="display:flex;gap:8px;margin:8px 0"><label class="mut">Asleep at<input type="time" value="${esc(s.bed)}" data-xi="bed"></label><label class="mut">Woke at<input type="time" value="${esc(s.wake)}" data-xi="wake"></label></div><div class="bars" style="height:60px">${week.map(d=>{const v=dayK(d).sleep||{},n=hoursSlept(v.bed,v.wake)||0;return `<div><i style="width:60%;height:${Math.min(n/10,1)*100}%;background:${n>=7?'var(--accent)':'#e59ab0'}" title="${d}: ${n} h"></i></div>`}).join('')}</div><div class="lbls">${week.map(d=>`<span>${DAYS[pd(d).getDay()]}</span>`).join('')}</div></div>`);
}

/* reading */
const READ=[{id:'r1',t:'',total:'',read:0,done:false}];
function readingCard(){
 const l=get('reading',READ),log=dayK().pages||{},sum=Object.values(log).reduce((a,b)=>a+b,0);
 return card('📖 Currently reading',`<p class="mut">${sum} pages today</p>`+l.filter(b=>!b.done).map(b=>`<div style="border-top:1px solid var(--line);padding:10px 0"><div class="add" style="margin:0"><input value="${esc(b.t)}" data-xi="bkt" data-id="${b.id}" placeholder="Book title" aria-label="Book title"><button class="x" data-x="bkdel" data-id="${b.id}" aria-label="Remove book">×</button></div><div class="stepper"><button data-x="pg" data-id="${b.id}" data-n="-1" aria-label="One page less">−</button><div style="text-align:center"><span class="big-num">${log[b.id]||0}</span><div class="mut">pages today · ${b.read} altogether</div></div><button class="p" data-x="pg" data-id="${b.id}" data-n="1" aria-label="One page more">+1</button></div><div class="add" style="justify-content:center"><button data-x="pg" data-id="${b.id}" data-n="5">+5</button><button data-x="pg" data-id="${b.id}" data-n="10">+10</button><button data-x="bkdone" data-id="${b.id}">Finished 🎀</button></div><label class="mut">Pages in the book<input type="number" min="1" value="${esc(b.total)}" data-xi="bktotal" data-id="${b.id}" placeholder="optional"></label>${+b.total?`<div class="bar" style="margin-top:6px"><i style="width:${Math.min(b.read/b.total,1)*100}%"></i></div>`:''}</div>`).join('')+'<button class="p" data-x="bkadd">+ Add a book</button>'+(l.some(b=>b.done)?'<p class="mut" style="margin-top:10px">Finished: '+l.filter(b=>b.done).map(b=>esc(b.t||'Untitled')).join(', ')+'</p>':''));
}

/* gut health */
const GUT=[['kefir','🥛 Kefir, first thing'],['veg','🥦 Veges'],['fruit','🍓 Fruits'],['broth','🍲 Bone broth']];
function gutCard(){
 const g=dayK().gut||{},week=[...Array(7)].map((_,i)=>iso(addD(new Date(),i-6)));
 return card('🌿 Gut health',GUT.map(([k,n])=>`<div class="row"><input type="checkbox" data-xi="gut" data-id="${k}" ${g[k]?'checked':''} aria-label="${n}"><span style="min-width:118px">${n}</span><input value="${esc(g[k+'_w'])}" data-xi="gutw" data-id="${k}" placeholder="What I had" aria-label="${n}, what I had"><small class="mut">${esc(g[k+'_at'])}</small></div>`).join('')+`<div class="scroll" style="margin-top:10px"><table><tr><th>This week</th>${week.map(d=>`<th>${DAYS[pd(d).getDay()]}</th>`).join('')}</tr>${GUT.map(([k,n])=>`<tr><td>${n}</td>${week.map(d=>`<td class="s">${(dayK(d).gut||{})[k]?'💗':'·'}</td>`).join('')}</tr>`).join('')}</table></div>`,'<a href="#f-wellness--gut" class="mut">Open</a>');
}

/* life wheel */
const AREAS=['Body','Mind','Money','Love','Family & home','Work','Growth','Fun'].map((n,i)=>({id:'w'+i,n,v:0}));
function wheelUI(){
 const l=get('wheel',AREAS),set_=l.filter(a=>a.v),life=set_.length?Math.round(set_.reduce((s,a)=>s+a.v,0)/set_.length*10):0,low=[...set_].sort((a,b)=>a.v-b.v)[0];
 const P=(r,a)=>[(150+r*Math.sin(a)).toFixed(1),(150-r*Math.cos(a)).toFixed(1)],arc=(r,i)=>{const a=i*Math.PI/4,b=a+Math.PI/4;return `M150 150L${P(r,a)}A${r} ${r} 0 0 1 ${P(r,b)}Z`};
 const ic=['💪','🧠','💶','💞','🏠','💼','🌱','✨'];
 let s=l.map((a,i)=>`<path d="${arc(140,i)}" fill="var(--soft)" stroke="#fff" stroke-width="2"/>${a.v?`<path d="${arc(36+a.v*10.4,i)}" fill="var(--accent)" opacity="${.45+(i%2)*.2}"/>`:''}`).join('');
 s+=l.map((a,i)=>[...Array(10)].map((_,j)=>{const r0=36+j*10.4,r1=r0+10.4,x=i*Math.PI/4,y=x+Math.PI/4;return `<path data-x="score" data-id="${a.id}" data-n="${j+1}" d="M${P(r0,x)}L${P(r1,x)}A${r1} ${r1} 0 0 1 ${P(r1,y)}L${P(r0,y)}Z" fill="transparent" style="cursor:pointer"/>`}).join('')).join('');
 s+=l.map((a,i)=>{const[x,y]=P(112,i*Math.PI/4+Math.PI/8);return `<text x="${x}" y="${y}" text-anchor="middle" dy="6" font-size="18" style="pointer-events:none">${ic[i]}</text>`}).join('');
 s+=`<circle cx="150" cy="150" r="36" fill="#fff"/><text x="150" y="150" text-anchor="middle" font-size="26" fill="var(--accent)">${life}</text><text x="150" y="168" text-anchor="middle" font-size="9" fill="var(--mut)">LIFE SCORE</text>`;
 return `<div class="wheelwrap"><div style="flex:1;min-width:min(100%,280px)"><svg viewBox="0 0 300 300" role="img" aria-label="Life wheel">${s}</svg><p class="mut" style="text-align:center">Tap inside a slice to score it from 1 to 10.</p></div><div class="areas"><div class="card" style="margin-bottom:8px"><p class="mut">FOCUS THIS WEEK</p><h3>${low?esc(low.n):'Score your areas first'}</h3>${low?`<p class="mut">Lowest right now: ${low.v} of 10. Pick one small step.</p>`:''}</div>${l.map((a,i)=>`<div class="area"><span>${ic[i]}</span><input value="${esc(a.n)}" data-xi="wn" data-id="${a.id}" aria-label="Area name"><button data-x="score" data-id="${a.id}" data-n="${Math.max(a.v-1,0)}" aria-label="Lower">−</button><b style="min-width:22px;text-align:center">${a.v||'–'}</b><button data-x="score" data-id="${a.id}" data-n="${Math.min(a.v+1,10)}" aria-label="Higher">+</button></div>`).join('')}</div></div>`;
}

/* money */
function moneyChart(){
 const y=mon('money').getFullYear(),cols=[['Income','#9cc79a'],['Expense','var(--accent)'],['Savings','#c9b8ee'],['Investment','#e8a982']];
 const data=MONTHS.map((_,m)=>cols.map(c=>monthTx(y+'-'+pad(m+1),c[0]))),max=Math.max(...data.flat(),1);
 return `<p>${cols.map(c=>`<span style="margin-right:12px;white-space:nowrap"><span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${c[1]}"></span> ${c[0]}</span>`).join('')}</p><div class="bars" style="margin-top:10px">${data.map((v,m)=>`<div>${v.map((n,i)=>`<i style="height:${n/max*100}%;background:${cols[i][1]}" title="${MONTHS[m]} ${cols[i][0]}: ${money(n)}"></i>`).join('')}</div>`).join('')}</div><div class="lbls">${MONTHS.map(m=>`<span>${m[0]}</span>`).join('')}</div><p class="mut" style="margin-top:8px">${data.flat().some(Boolean)?y+' · highest bar '+money(max):'Add rows in Income and expenses below and the bars appear.'}</p>`;
}
const MONEY_NEW=[W('fi-chart','moneychart','My money chart'),
 tbl('fi-sal','Salaries to be paid',['Name','Role','Amount €:number','Pay date:date','Paid:check'],{wide:1}),
 tbl('fi-inv','Investment goals',['Investment','Target €:number','Invested €:number','By:date'],{wide:1,chart:'invest'})];
{const m=DEF.find(f=>f.id==='money').tabs[0].blocks;const s=m.find(b=>b.id==='fi-save');s.title='Saving goals';s.wide=1;m.splice(1,0,MONEY_NEW[0],s,MONEY_NEW[2],MONEY_NEW[1]);m.splice(m.lastIndexOf(s),1);
 const t=m.find(b=>b.id==='fi-tx');t.cols=t.cols.map(c=>c.startsWith('Type:')?'Type:Expense|Income|Savings|Investment':c)}
function withNew(l){if(S.v5||!S.layout)return l;const f=l.find(x=>x.id==='money');if(f&&f.tabs[0]){const b=f.tabs[0].blocks;MONEY_NEW.forEach(n=>{if(!b.some(x=>x.id===n.id))b.push(clone(n))});const t=b.find(x=>x.id==='fi-tx');if(t)t.cols=t.cols.map(c=>c.startsWith('Type:')?'Type:Expense|Income|Savings|Investment':c)}return l}
const investBars=data=>data.filter(r=>+r['Target €']).map(r=>`<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between"><span>${esc(r.Investment||'Investment')}</span><b>${money(r['Invested €'])} of ${money(r['Target €'])}</b></div><div class="bar"><i style="width:${Math.min((+r['Invested €']||0)/r['Target €'],1)*100}%"></i></div></div>`).join('');

/* notifications */
const rems=()=>get('reminders',[]);
function alerts(){
 const t=today(),soon=iso(addD(new Date(),7)),now=new Date().toTimeString().slice(0,5),out=[];
 rems().filter(r=>!r.done&&(r.date||t)<=t&&(r.date<t||!r.time||r.time<=now)).forEach(r=>out.push('⏰ '+r.t));
 get('tasks',[]).filter(x=>!x.done&&x.due&&x.due<=t).forEach(x=>out.push('☑ Task due: '+x.t));
 onDay(t).filter(e=>e.repeat==='none'||!e.repeat).forEach(e=>out.push('📅 Today: '+e.title));
 rowsOf('fi-bill').filter(r=>!r.Paid&&r.Due&&r.Due<=soon).forEach(r=>out.push('💶 Bill: '+(r.Bill||'Bill')+' due '+short(r.Due)));
 rowsOf('fi-sal').filter(r=>!r.Paid&&r['Pay date']&&r['Pay date']<=soon).forEach(r=>out.push('💼 Salary: '+(r.Name||'Someone')+' due '+short(r['Pay date'])));
 get('countdowns',COUNTS).forEach(c=>{const d=nextDate(c);if(d&&d>=t&&d<=soon)out.push('🎀 '+c.t+' '+inDays(d))});
 return out;
}
function bell(){const n=alerts().length;$('#bell').innerHTML='🔔'+(n?`<b>${n}</b>`:'')}
function notifUI(){
 $('#notif').innerHTML=`<div class="ch"><h3>Notifications</h3><button data-x="bell">Close</button></div>${alerts().map(a=>`<div class="card" style="margin-bottom:8px">${esc(a)}</div>`).join('')||'<p class="mut">All clear, lovely 🎀</p>'}<h3 style="margin:14px 0 6px">My reminders</h3>${rems().map(r=>`<div class="row"><input type="checkbox" data-xi="remdone" data-id="${r.id}" ${r.done?'checked':''} aria-label="Done"><span style="flex:1" class="${r.done?'done':''}">${esc(r.t)}<br><small class="mut">${r.date?short(r.date):''} ${esc(r.time)}</small></span><button class="x" data-x="remdel" data-id="${r.id}" aria-label="Delete">×</button></div>`).join('')}<form data-xf="rem"><div class="add"><input name="t" placeholder="Remind me to…" aria-label="Remind me to"></div><div class="add"><input type="date" name="date" value="${today()}" aria-label="Date"><input type="time" name="time" aria-label="Time"></div><div class="add"><button class="p">Add reminder</button></div></form><p class="mut" style="margin-top:10px">Reminders ring while your planner is open.</p>`;
}

const PAGES={wheel:()=>head('Your life wheel','See which part of life needs you.')+`<div class="card">${wheelUI()}</div>`,
 gut:()=>head('Gut health','Log it as you have it.')+`<div class="grid">${gutCard()}</div>`,
 sleep:()=>head('Sleep','Rest is part of the plan.')+`<div class="grid">${sleepCard()}</div>`,
 reading:()=>head('Reading','One page at a time.')+`<div class="grid">${readingCard()}</div>`,
 countdown:()=>head('Countdowns','Sweet things ahead.')+`<div class="grid">${countCard()}</div>`};

document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-x]');if(!el||mode==='loading')return;const d=el.dataset,x=d.x;
 if(x==='bell'){const n=$('#notif');n.hidden=!n.hidden;if(!n.hidden)notifUI();return}
 if(x==='affedit')cur.affEdit=!cur.affEdit;
 if(x==='len'){timer.len=+d.n;timer.left=d.n*60;timer.end=0}
 if(x==='addpri')setDay(k=>k.pri.push(''));
 if(x==='score')upd('wheel',AREAS,l=>byId(l,d.id).v=+d.n);
 if(x==='cddel')upd('countdowns',COUNTS,l=>del(l,d.id));
 if(x==='bkadd')upd('reading',READ,l=>l.push({id:uid(),t:'',total:'',read:0,done:false}));
 if(x==='bkdel')return sure('Remove this book?',()=>upd('reading',READ,l=>del(l,d.id)));
 if(x==='bkdone')upd('reading',READ,l=>byId(l,d.id).done=true);
 if(x==='pg'){const n=Math.max(+d.n,-((dayK().pages||{})[d.id]||0));setDay(k=>{k.pages=k.pages||{};k.pages[d.id]=(k.pages[d.id]||0)+n});upd('reading',READ,l=>{const b=byId(l,d.id);b.read=Math.max(0,b.read+n)})}
 if(x==='remdel'){upd('reminders',[],l=>del(l,d.id));notifUI();bell();return}
 render();
});
const later=()=>setTimeout(()=>{if(!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))render()},80);
document.addEventListener('input',ev=>{
 const e=ev.target,d=e.dataset,i=d.xi,v=e.value;if(!i)return;
 if(i==='cdt')upd('countdowns',COUNTS,l=>byId(l,d.id).t=v);
 if(i==='cdd')upd('countdowns',COUNTS,l=>byId(l,d.id).d=v);
 if(i==='bed'||i==='wake')setDay(k=>{k.sleep=k.sleep||{};k.sleep[i]=v});
 if(i==='bkt')upd('reading',READ,l=>byId(l,d.id).t=v);
 if(i==='bktotal')upd('reading',READ,l=>byId(l,d.id).total=v);
 if(i==='gutw')setDay(k=>{k.gut=k.gut||{};k.gut[d.id+'_w']=v});
 if(i==='wn')upd('wheel',AREAS,l=>byId(l,d.id).n=v);
});
document.addEventListener('change',ev=>{
 const e=ev.target,d=e.dataset,i=d.xi;if(!i)return;
 if(i==='gut'){setDay(k=>{k.gut=k.gut||{};k.gut[d.id]=e.checked;k.gut[d.id+'_at']=e.checked?new Date().toTimeString().slice(0,5):''});render();return}
 if(i==='remdone'){upd('reminders',[],l=>byId(l,d.id).done=e.checked);notifUI();bell();return}
 later();
});
document.addEventListener('submit',ev=>{
 const f=ev.target,k=f.dataset.xf;if(!k)return;ev.preventDefault();const v=Object.fromEntries(new FormData(f));if(!v.t.trim())return;
 if(k==='cd'){upd('countdowns',COUNTS,l=>l.push({id:uid(),t:v.t,d:'',y:false}));render()}
 if(k==='rem'){upd('reminders',[],l=>l.push({id:uid(),t:v.t,date:v.date,time:v.time,done:false}));notifUI();bell()}
});
let rung='';
setInterval(()=>{if(mode==='loading')return;const now=new Date().toTimeString().slice(0,5);
 rems().forEach(r=>{const key=r.id+today()+now;if(!r.done&&r.date===today()&&r.time===now&&!rung.includes(key)){rung+=key;chime();toast('⏰ '+r.t);bell()}})},10000);

/* ---------- home: movable sections ---------- */
const HOME=[['day','My day at a glance and water'],['gut','Gut health',1],['reading','Currently reading',1],['count','Countdowns',1],['work','My workspaces'],['mood','How are you, focus timer, affirmation'],['tiles','What I have done'],['sleep','Sleep counter'],['lists','Habits, to-dos, priorities and schedule'],['habits','Habits this week'],['soon','Coming up']];
function homeLook(){const v=get('homelook',{order:[],hide:[]}),known=HOME.map(h=>h[0]),order=v.order.filter(k=>known.includes(k));known.forEach(k=>{if(!order.includes(k))order.push(k)});return{order,hide:v.hide}}
function homeSection(k){
 const all=layout();
 const peek=(fid,title,bid,label,date)=>card(title,rowsOf(bid).slice(0,5).map(r=>`<div class="row" style="justify-content:space-between"><span>${esc(r[label]||'Untitled')}</span><span class="mut">${esc(r[date]||'')}</span></div>`).join('')||'<p class="mut">Nothing added yet.</p>',`<a href="#f-${fid}">Open ›</a>`);
 switch(k){
  case'day':return `<div class="top2">${glanceRings()}${waterCard()}</div>`;
  case'gut':return gutCard();
  case'reading':return readingCard();
  case'count':return countCard();
  case'work':return `<div class="head"><h2>My workspaces</h2><span><button data-x="covers">📷 Folder photos</button> <button data-a="arrange">✎ Arrange and customize</button></span></div><div class="folders bigs">${all.filter(f=>f.big).map(folderLink).join('')}</div><div class="folders">${all.filter(f=>!f.big).map(folderLink).join('')}</div>`;
  case'mood':return `<div class="trio">${feelCard(`<textarea data-i="daynote" placeholder="Tell your planner about it. What are you grateful for?" aria-label="Today's note">${esc(dayK().note)}</textarea>`)}${timerCard()}${affCard()}</div>`;
  case'tiles':return tiles();
  case'sleep':return `<div class="grid">${sleepCard()}</div>`;
  case'lists':return `<div class="grid">${dailyCard()}${todoCard()}${prioCard()}${glanceCard()}${meetCard()}${card('🎡 Life wheel','<p class="mut">Score the areas of your life.</p>','<a href="#wheel">Open ›</a>')}</div>`;
  case'habits':return `<div class="grid">${card('Habits this week',habitsBody(),'','wide')}</div>`;
  case'soon':return `<h2 style="margin:6px 0 12px">Coming up</h2><div class="grid">${card('My travels',trips().filter(t=>!t.been).slice(0,5).map(t=>`<div class="row" style="justify-content:space-between"><span>${esc(t.place)}</span><span class="mut">${esc(t.from)}</span></div>`).join(''),'<a href="#f-trips">Open ›</a>')}${card('My challenges',chals().slice(0,5).map(c=>`<div class="row" style="justify-content:space-between"><span>${esc(c.name)}</span><span class="mut">${count(c)} / ${c.days}</span></div>`).join('')||'<p class="mut">Nothing added yet.</p>','<a href="#f-challenges">Open ›</a>')}${peek('projects','My projects','pj-list','Project','Deadline')}</div>`;
 }
 return'';
}
function homeSections(){
 const L=homeLook();let out=`<div style="text-align:right;margin-bottom:10px"><button class="${cur.homeEdit?'p':''}" data-x="homeedit">${cur.homeEdit?'✓ Done':'✎ Edit my home page'}</button></div>`,row='';
 if(cur.homeEdit)out+=card('Move or hide sections',L.order.map((k,i)=>{const off=L.hide.includes(k);return `<div class="row"><span style="flex:1;${off?'opacity:.45':''}">${HOME.find(h=>h[0]===k)[1]}</span><button data-x="homemove" data-id="${k}" data-n="-1" aria-label="Move up" ${i?'':'disabled'}>↑</button><button data-x="homemove" data-id="${k}" data-n="1" aria-label="Move down" ${i<L.order.length-1?'':'disabled'}>↓</button><button data-x="homehide" data-id="${k}">${off?'Show':'Hide'}</button></div>`}).join('')+`<div class="row"><span style="flex:1">Photos by the side</span><button data-x="homehide" data-id="photos">${L.hide.includes('photos')?'Show':'Hide'}</button></div>`+'<button class="x" data-x="homereset">Back to the first layout</button>')+'<div style="height:14px"></div>';
 const flush=()=>{if(row){out+=`<div class="grid">${row}</div>`;row=''}};
 const top=out;out='';
 L.order.filter(k=>!L.hide.includes(k)).forEach(k=>{if(HOME.find(h=>h[0]===k)[2])row+=homeSection(k);else{flush();out+=homeSection(k)}});
 flush();const ph=!L.hide.includes('photos');
 return top+(ph?`<div class="homewrap"><div style="min-width:0">${out}</div><div class="sidepics card"><div class="ch"><h3>My photos</h3><button class="x" data-x="homehide" data-id="photos">Hide</button></div>${gallery('sidephotos')}</div></div>`:out);
}
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-x^=home]');if(!el||mode==='loading')return;const{x,id,n}=el.dataset,L=homeLook();
 if(x==='homeedit')cur.homeEdit=!cur.homeEdit;
 if(x==='homemove'){move(L.order,L.order.indexOf(id),+n);set('homelook',L)}
 if(x==='homehide'){L.hide=L.hide.includes(id)?L.hide.filter(k=>k!==id):[...L.hide,id];set('homelook',L)}
 if(x==='homereset')set('homelook',{order:[],hide:[]});
 render();
});
/* ---------- pages inside folders, folder photos, open-book planner ---------- */
const EXTRA={edu:[['reading','📖 Reading',()=>readingCard()]],wellness:[['sleep','🌙 Sleep',()=>sleepCard()],['gut','🌿 Gut health',()=>gutCard()]]};
function extraTabs(id,on){return (EXTRA[id]||[]).map(x=>`<a class="${x[0]===on?'on':''}" href="#f-${id}--${x[0]}">${x[1]}</a>`).join('')}
function coverPicker(){modal('Choose a folder, then a photo',[],null,layout().map(f=>[(f.cover?'📷 ':'')+f.name,()=>{if(f.cover)modal(f.name,[],null,[['Choose another photo',()=>pick(a=>{close();editLayout(L=>byId(L,f.id).cover=a)})],['Back to the pattern',()=>{close();editLayout(L=>delete byId(L,f.id).cover)}]]);else pick(a=>{close();editLayout(L=>byId(L,f.id).cover=a)})}]))}

const leoUrl=()=>'url("data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="160">${texture('leopard')}</svg>`)+'")';
const TABC=['#e9b7c6','#c98ba0','#eedfe2','#d9a0b0'];
function openBook(month,mode,pages){
 const tabs=MONTHS.map((m,i)=>`<button class="${month===i?'on':''}" style="background:${month===i?'var(--accent)':TABC[i%4]}" data-x="bm" data-m="${i}">${m.slice(0,3)}</button>`).join('');
 const side=[['today','Day'],['week','Week'],['month','Month'],['f-wellness--c','Journal'],['notes','Notes']].map((t,i)=>`<a class="${t[0]===mode?'on':''}" style="background:${t[0]===mode?'var(--accent)':TABC[i%4]}" href="#${t[0]}">${t[1]}</a>`).join('');
 return `<div class="ob"><div class="obtop">${tabs}</div><div class="obrow"><div class="obcover" style='background-image:${leoUrl().replace(/'/g,'%27')}'><span class="obrib"></span>${pages}</div><div class="obside">${side}</div></div></div>`;
}
const plans=d=>onDay(d).filter(e=>e.repeat!=='daily');
function dayCell(d){
 const t=get('tasks',[]).filter(x=>x.due===d);
 return `<div class="obday ${d===today()?'now':''}"><div class="obh"><span>${DAYS[pd(d).getDay()]} <b>${pd(d).getDate()}</b></span><button class="x" data-a="newev" data-d="${d}" aria-label="Add event">+</button></div>${t.map(x=>`<label class="obt"><input type="checkbox" data-c="task" data-id="${x.id}" ${x.done?'checked':''}><span class="${x.done?'done':''}">${esc(x.t)}</span></label>`).join('')}${plans(d).map(e=>chip(e,d)).join('')}<form data-xf="wtask" data-d="${d}"><input name="t" placeholder="Task" aria-label="Add a task"></form></div>`;
}
function bookPage(){
 const s=sunday(addD(new Date(),cur.week*7)),ds=[...Array(7)].map((_,i)=>iso(addD(s,i))),mid=addD(s,4),wk=ds[0];
 const tabs=MONTHS.map((m,i)=>`<button class="mark ${mid.getFullYear()===2027&&mid.getMonth()===i?'on':''}" style="--c:${['#e98cab','#d9667f','#f2a7a0','#f4b886','#e9c46a','#a8c5a0','#8fc1c4','#96b4dc','#ab9fd8','#c493c9','#c9707d','#a8446a'][i]}" data-a="mark" data-m="${i}">${m.slice(0,3)}</button>`).join('');
 return head('Weekly planner','Tap a bookmark to jump to a month. Tap an empty spot to add a plan.',viewBar())+`<p style="margin-bottom:10px">${nav('week',pd(ds[0]).toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' to '+pd(ds[6]).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))} <button data-a="thisweek">This week</button></p>
 <div class="bookwrap"><div class="book"><span class="ribbon"></span><div class="page"><h2><i>${MONTHS[mid.getMonth()]}</i> ${mid.getFullYear()}</h2><div class="scroll">${timeGrid(ds.slice(0,4),34)}</div></div><div class="page"><h2><i>week of</i> ${pd(ds[0]).getDate()} ${MONTHS[pd(ds[0]).getMonth()].slice(0,3)}</h2><div class="scroll">${timeGrid(ds.slice(4),34)}</div></div></div><div class="marks">${tabs}</div></div><section class="card" style="margin-top:14px"><h3>This week I will</h3><textarea data-i="raw" data-k="wk-${wk}" placeholder="My focus, goals and notes…" aria-label="Weekly focus">${esc(get('wk-'+wk,''))}</textarea></section>`;
}
function monthPage(){
 const m=mon('month'),y=m.getFullYear(),mo=m.getMonth(),pre=iso(m).slice(0,7),n=new Date(y,mo+1,0).getDate();
 let g=DAYS.map(d=>`<div class="mut obdn">${d}</div>`).join('')+'<div></div>'.repeat(m.getDay());
 for(let i=1;i<=n;i++){const d=pre+'-'+pad(i),ev=plans(d);g+=`<div class="obc ${d===today()?'now':''}"><div class="obh"><b>${i}</b><button class="x" data-a="newev" data-d="${d}" aria-label="Add event">+</button></div>${ev.slice(0,2).map(e=>chip({...e,start:''},d)).join('')}${ev.length>2?`<small class="mut">${ev.length-2} more</small>`:''}</div>`}
 const soon=[];for(let i=1;i<=n;i++){const d=pre+'-'+pad(i);if(d<today())continue;plans(d).forEach(e=>soon.push([d,(e.start?e.start+' · ':'')+e.title]));get('tasks',[]).filter(x=>!x.done&&x.due===d).forEach(x=>soon.push([d,x.t]))}
 return head('Monthly calendar','Events, deadlines and plans in one place.',`<button data-a="ics">⤓ Save calendar</button> <button class="p" data-a="newev" data-d="${today()}">+ Event</button>`)+`<p style="margin-bottom:10px">${nav('month',MONTHS[mo]+' '+y)}</p>`+
 openBook(mo,'month',`<div class="obpage"><h2 class="obm">${MONTHS[mo]}</h2><div class="obgrid">${g}</div></div><div class="obpage"><p class="mut">Focus for ${MONTHS[mo]}</p><input class="obline" data-i="raw" data-k="mfocus-${pre}" value="${esc(get('mfocus-'+pre,''))}" placeholder="What is this month about?" aria-label="Focus for this month"><h3 style="margin:14px 0 6px">Coming up this month</h3>${soon.slice(0,12).map(([d,t])=>`<div class="row"><span class="mut" style="width:74px;flex:none">${d===today()?'Today':pd(d).getDate()+' '+MONTHS[mo].slice(0,3)}</span><span style="flex:1">${esc(t)}</span></div>`).join('')||'<p class="mut">Nothing planned yet.</p>'}<h3 style="margin:14px 0 6px">Quick notes</h3><textarea data-i="raw" data-k="mnotes-${pre}" placeholder="Jot here" aria-label="Quick notes">${esc(get('mnotes-'+pre,''))}</textarea></div>`);
}
PAGES.notes=()=>head('Notes','Anything on your mind.')+`<div class="card"><textarea data-i="raw" data-k="notes" style="min-height:360px" placeholder="Write here…" aria-label="Notes">${esc(get('notes',''))}</textarea></div>`;
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-x=bm],[data-x=covers]');if(!el||mode==='loading')return;
 if(el.dataset.x==='covers')return coverPicker();
 const m=+el.dataset.m,n=new Date();
 if(route()==='month')cur.month=(2027-n.getFullYear())*12+m-n.getMonth();
 else cur.week=Math.round((sunday(new Date(2027,m,4))-sunday(new Date(new Date().setHours(0,0,0,0))))/6048e5);
 render();
});
document.addEventListener('submit',ev=>{
 const f=ev.target;if(f.dataset.xf!=='wtask')return;ev.preventDefault();const t=f.elements.t.value.trim();
 if(t){upd('tasks',[],l=>l.push({id:uid(),t,due:f.dataset.d,done:false}));render()}
});
document.head.insertAdjacentHTML('beforeend',`<style>
.homewrap{display:grid;grid-template-columns:minmax(0,1fr) 210px;gap:14px;align-items:start}.sidepics .gal{grid-template-columns:1fr}@media(max-width:1000px){.homewrap{grid-template-columns:minmax(0,1fr)}.sidepics .gal{grid-template-columns:repeat(auto-fill,minmax(120px,1fr))}}
.obtop{display:flex;gap:3px;overflow-x:auto;padding:0 14px}.obtop button{flex:1;min-width:44px;border:0;border-radius:10px 10px 0 0;padding:5px 2px;font-size:12px}.obtop button.on{color:#fff;padding-bottom:9px}
.obrow{display:flex;align-items:flex-start}.obcover{flex:1;min-width:0;display:grid;grid-template-columns:1fr 1fr;padding:11px;border-radius:18px;background-size:200px 160px;box-shadow:0 16px 34px #4a1a3040;position:relative}
.obpage{background:#fffdfb;padding:14px;min-width:0}.obpage:nth-of-type(2){border-radius:12px 0 0 12px;box-shadow:inset -18px 0 22px -18px #0004}.obpage:nth-of-type(3){border-radius:0 12px 12px 0;box-shadow:inset 18px 0 22px -18px #0004}
.obrib{position:absolute;top:-4px;right:38px;width:18px;height:52px;background:#d9b56c;clip-path:polygon(0 0,100% 0,100% 100%,50% 82%,0 100%);z-index:2}
.obside{display:flex;flex-direction:column;gap:4px;padding-top:26px}.obside a{writing-mode:vertical-rl;padding:12px 5px;border-radius:0 10px 10px 0;text-decoration:none;color:var(--ink);font-size:12px}.obside a.on{color:#fff}
.quad{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;padding:6px}.obday{padding:8px;border:.5px solid var(--line);min-height:250px;display:flex;flex-direction:column;gap:3px}.obday textarea{flex:1}.obday form{margin-top:auto}.obday.now,.obc.now{background:var(--soft)}
.obh{display:flex;justify-content:space-between;align-items:center}.obday .obh b{font:22px 'Playfair Display',serif}.obt{display:flex;gap:6px;align-items:center;font-size:12px}
.obm{font:400 40px 'Great Vibes',cursive!important;color:var(--accent)}.obgrid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.obdn{text-align:center;font-size:11px}.obc{border-top:1px solid var(--line);min-height:72px;padding:2px;font-size:12px}.obc .obh button{padding:0 2px}
.obline{border:0!important;border-bottom:1px solid var(--line)!important;border-radius:0!important;background:transparent!important}
@media(max-width:760px){.obrow{flex-direction:column-reverse;align-items:stretch}.obside{flex-direction:row;padding:0 10px;gap:3px}.obside a{writing-mode:horizontal-tb;flex:1;text-align:center;border-radius:10px 10px 0 0;padding:6px 2px}.obcover{grid-template-columns:minmax(0,1fr);gap:8px;padding:8px}.obpage:nth-of-type(n){border-radius:12px;box-shadow:none}.obday{min-height:150px}}
</style>`);

boot();
