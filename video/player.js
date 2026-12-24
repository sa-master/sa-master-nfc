/* Плеєр відео з YouTube: спільний для головної й /video/.
   Будь-яке посилання з data-video="id" (і data-title, data-vertical) відкривається поверх сторінки й одразу грає.
   data-vertical — відео на весь екран. Коли відео закінчилось: обкладинка наступного з черги, через 5 с воно стартує саме; нижче кнопка заявки.
   Нове відео на сайті треба додати і в ЧЕРГУ нижче, і обкладинку video/img/ID-m.jpg (720×405).
   YouTube вантажиться лише після натискання; без JS посилання веде на YouTube. */
(function(){
  var HOST='https://www.youtube-nocookie.com',WAIT=5;
  /* ЧЕРГА: id, назва, 1 = вертикальне. Спершу серіал і короткі, довгі в кінці */
  var QUEUE=[
    ['UWb5HJnGImY','Санти/метри. 1 серія'],['udFUKM9POjo','Санти/метри. 2 серія'],['oUX44mOtVaI','Санти/метри. 3 серія'],
    ['ZcMJSFuk8bc','Огляд об’єкта'],['QrsrVlnKFTw','Чистовий монтаж',1],['n6NNrEFlZzo','Комплексний монтаж'],['EF6xjp3QaB0','PROМОНТАЖНИК',1],
    ['6XTaE5ceJts','Про що мовчать дизайнери',1],['gJLuI7p0BxY','Сантехніка в сучасній квартирі',1],['OW8ef9KMf5U','Монтаж зблизька',1],['8yLPX0tFJUQ','Прем’єра серіалу',1],
    ['0qN3uW2aptQ','«Сніданок з 1+1»'],['PfZYWxhHzgE','Душова рама GROHE'],['J1lq_KjYKUc','Захист від затоплення Ajax'],['YD0UYt7HMPY','Вузол вводу Oventrop'],
    ['A6UYNb4kEL8','Сантехнік проти ChatGPT'],['xTQIJ7wgTME','Подкаст FADO PRO TALKS']
  ],SERIES=3;
  var css='.vpl{position:fixed;inset:0;z-index:12500;display:flex;flex-direction:column;justify-content:center;background:#000;font-family:inherit}.vpl[hidden],.vpl [hidden]{display:none}'
  +'.vpl-f{position:relative;flex:none;width:min(75rem,100%,calc(100vh*16/9));aspect-ratio:16/9;margin:0 auto;background:#000}.vpl-f iframe{display:block;width:100%;height:100%;border:0}'
  +'.vpl.v .vpl-f{width:100%;height:100%;aspect-ratio:auto}.vpl.v .vpl-x{right:auto;left:12px}.vpl.v .vpl-s{left:68px}'
  +'.vpl-w{position:absolute;inset:0;background:#000;pointer-events:none}.vpl-w::after{content:"";position:absolute;left:50%;top:50%;width:36px;height:36px;margin:-18px;border-radius:50%;border:3px solid rgba(255,255,255,.25);border-top-color:#fff;animation:vpl 1s linear infinite}@keyframes vpl{to{transform:rotate(1turn)}}'
  +'.vpl-x{position:absolute;z-index:2;top:calc(10px + env(safe-area-inset-top));right:12px;width:44px;height:44px;border:0;border-radius:50%;background:rgba(60,64,70,.85);color:#fff;font-size:1.6rem;line-height:1;cursor:pointer}'
  +'.vpl-s{position:absolute;z-index:2;top:calc(10px + env(safe-area-inset-top));left:12px;height:44px;padding:0 18px;border:0;border-radius:22px;background:#fff;color:#111;font-family:inherit;font-size:.95rem;font-weight:600;cursor:pointer}'
  +'.vpl-e{position:absolute;z-index:1;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#000}.vpl-e{gap:18px}'
  +'.vpl-n{display:block;width:min(30rem,calc(100% - 20px),calc((100vh - 190px)*16/9));padding:0;border:0;background:none;color:#fff;font-family:inherit;font-size:1.05rem;font-weight:600;text-align:center;cursor:pointer}'
  +'.vpl-c{position:relative;display:block;aspect-ratio:16/9;margin-bottom:12px;border-radius:17px;overflow:hidden;background:#1c1c1e center/cover}'
  +'.vpl-c svg{position:absolute;left:50%;top:50%;width:76px;height:76px;margin:-38px}.vpl-c circle{fill:rgba(0,0,0,.55);stroke:rgba(255,255,255,.3);stroke-width:4}.vpl-c .t{fill:none;stroke:#fff;stroke-dasharray:214;stroke-dashoffset:214;transform:rotate(-90deg);transform-origin:center}.vpl-c .go{animation:vpln '+WAIT+'s linear forwards}@keyframes vpln{to{stroke-dashoffset:0}}'
  +'.vpl-r{display:flex;align-items:center;justify-content:center;flex:none;width:min(30rem,calc(100% - 20px));height:52px;margin:0 auto;border-radius:17px;background:#007AFF;color:#fff;font-weight:700;font-size:.95rem;text-decoration:none}';
  var style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
  var box=document.createElement('div');box.className='vpl';box.hidden=true;box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
  box.innerHTML='<button class="vpl-x" type="button" aria-label="Закрити">×</button><button class="vpl-s" type="button" hidden>Увімкнути звук</button><div class="vpl-f"></div><div class="vpl-e" hidden><button class="vpl-n" type="button"><span class="vpl-c"><svg viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="34"/><circle class="t" cx="38" cy="38" r="34"/><path d="M31 25v26l21-13z" fill="#fff"/></svg></span><span class="vpl-t"></span></button><a class="vpl-r" href="/#zayavka">ЗАЛИШИТИ ЗАЯВКУ</a></div>';
  document.body.appendChild(box);
  var x=box.querySelector('.vpl-x'),sound=box.querySelector('.vpl-s'),frame=box.querySelector('.vpl-f'),req=box.querySelector('.vpl-r'),end=box.querySelector('.vpl-e'),nextBtn=box.querySelector('.vpl-n'),cover=box.querySelector('.vpl-c'),ring=box.querySelector('.t');
  var last=null,overflow='',iframe=null,wait=null,ready=false,state=-1,timers=[],now=null,next=null,playing=false,muted=false,count=null;
  var seen=[];try{seen=JSON.parse(sessionStorage.getItem('sa_video_seen'))||[];}catch(e){}
  function later(fn,ms){timers.push(setTimeout(fn,ms));}
  function say(func,args){if(iframe&&iframe.contentWindow)iframe.contentWindow.postMessage(JSON.stringify({event:'command',func:func,args:args||[]}),HOST);}
  function reveal(){if(wait)wait.hidden=true;}
  function fresh(v){return v&&seen.indexOf(v[0])<0;}
  function pick(){   /* після серії — наступна серія, інакше перше ще не бачене з черги */
    var i=QUEUE.findIndex(function(v){return v[0]===now[0];});
    if(i>=0&&i<SERIES-1&&fresh(QUEUE[i+1]))return QUEUE[i+1];
    return QUEUE.find(fresh)||null;
  }
  function started(){   /* відео справді заграло: рахуємо один раз за візит */
    playing=true;
    if(!fresh(now))return;
    seen.push(now[0]);try{sessionStorage.setItem('sa_video_seen',JSON.stringify(seen));}catch(e){}
    if(window.SMStats)window.SMStats.event('video-'+now[1]);
  }
  function ended(){
    playing=false;sound.hidden=true;next=pick();nextBtn.hidden=!next;end.hidden=false;
    if(!next)return;
    cover.style.backgroundImage='url(/video/img/'+next[0]+'-m.jpg)';
    box.querySelector('.vpl-t').textContent='Далі: '+next[1];
    ring.classList.remove('go');ring.getBoundingClientRect();ring.classList.add('go');
    clearTimeout(count);count=setTimeout(function tick(){
      if(document.hidden)count=setTimeout(tick,1000);else goNext();   /* сторінку згорнули — чекаємо */
    },WAIT*1000);
  }
  function show(v){now=v;box.classList.toggle('v',!!v[2]);box.setAttribute('aria-label',v[1]);if(iframe)iframe.title=v[1];}
  function goNext(){   /* той самий плеєр, щоб телефон не забрав дозвіл на звук */
    if(!iframe||!next||end.hidden)return;
    clearTimeout(count);timers.forEach(clearTimeout);timers=[];
    show(next);next=null;state=-1;end.hidden=true;wait.hidden=false;sound.hidden=!muted;later(reveal,10000);
    say('loadVideoById',[now[0]]);later(check,1500);
  }
  function listen(){   /* просимо плеєр повідомляти про свій стан */
    if(!iframe||ready)return;
    iframe.contentWindow.postMessage(JSON.stringify({event:'listening',id:1}),HOST);later(listen,250);
  }
  function onReady(){
    if(ready)return;ready=true;say('playVideo');
    later(check,900);
  }
  function check(){   /* телефон може не дозволити старт зі звуком: тоді одразу граємо без звуку й показуємо кнопку */
    if(state===1||playing||!end.hidden)return;
    if(state===3)return later(check,500);   /* уже вантажиться — чекаємо */
    muted=true;say('mute');say('playVideo');sound.hidden=false;
  }
  window.addEventListener('message',function(e){
    if(!iframe||e.source!==iframe.contentWindow||e.origin!==HOST)return;
    var d;try{d=JSON.parse(e.data);}catch(_){return;}
    var st=d.event==='onStateChange'?d.info:d.info&&d.info.playerState;
    if(typeof st==='number'&&end.hidden)state=st;
    if(st===1&&end.hidden&&!playing){started();later(reveal,250);}
    if(st===0&&playing)ended();   /* кінець: замість порад YouTube — наступне відео й кнопка заявки */
    if(d.event==='onError')reveal();
    if(d.event==='onReady'||d.event==='initialDelivery')onReady();
  });
  function open(a){
    var id=a.dataset.video,vertical='vertical' in a.dataset;
    last=a;ready=playing=muted=false;state=-1;sound.hidden=end.hidden=true;
    iframe=document.createElement('iframe');
    iframe.src=HOST+'/embed/'+id+'?autoplay=1&playsinline=1&rel=0&hl=uk&enablejsapi=1&origin='+encodeURIComponent(location.origin);
    iframe.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';iframe.allowFullscreen=true;iframe.referrerPolicy='strict-origin-when-cross-origin';
    iframe.addEventListener('load',listen);
    wait=document.createElement('div');wait.className='vpl-w';later(reveal,10000);   /* екран YouTube ховаємо, доки відео не заграє; 10 с — запас, якщо щось пішло не так */
    show(QUEUE.find(function(v){return v[0]===id;})||[id,a.dataset.title||'Відео',vertical]);
    frame.replaceChildren(iframe,wait);
    overflow=document.body.style.overflow;box.hidden=false;document.body.style.overflow='hidden';x.focus({preventScroll:true});
    history.pushState({video:1},'');   /* щоб «назад» на телефоні закривало відео, а не сторінку */
    /* Android: ховаємо й панелі браузера */
    if(vertical&&/Android/.test(navigator.userAgent)&&box.requestFullscreen)box.requestFullscreen().catch(function(){});
  }
  function hide(){
    if(box.hidden)return;
    timers.forEach(clearTimeout);timers=[];clearTimeout(count);iframe=wait=next=null;end.hidden=true;
    box.hidden=true;frame.replaceChildren();document.body.style.overflow=overflow;
    if(document.fullscreenElement===box)document.exitFullscreen().catch(function(){});
    if(last)last.focus({preventScroll:true});
  }
  function close(){if(history.state&&history.state.video)history.back();else hide();}
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('[data-video]');
    if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();open(a);
  });
  /* з'єднання готуємо ще на дотик, щоб відео стартувало швидше */
  document.addEventListener('pointerdown',function warm(e){
    if(!e.target.closest||!e.target.closest('[data-video]'))return;
    document.removeEventListener('pointerdown',warm);
    var l=document.createElement('link');l.rel='preconnect';l.href=HOST;document.head.appendChild(l);
  });
  sound.addEventListener('click',function(){
    muted=false;sound.hidden=true;say('unMute');say('setVolume',[100]);say('playVideo');
  });
  nextBtn.addEventListener('click',goNext);
  x.addEventListener('click',close);
  box.addEventListener('click',function(e){if(e.target===box)close();});
  req.addEventListener('click',function(e){
    var launch=document.getElementById('requestLaunch');if(!launch)return;   /* на /video/ — перехід на головну */
    e.preventDefault();close();hide();launch.click();
  });
  document.addEventListener('fullscreenchange',function(){if(!document.fullscreenElement&&!box.hidden&&box.classList.contains('v'))close();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!box.hidden)close();});
  window.addEventListener('popstate',hide);
  window.addEventListener('pageshow',function(e){if(e.persisted)hide();});
})();
