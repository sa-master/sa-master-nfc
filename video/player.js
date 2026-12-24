/* Плеєр відео з YouTube: спільний для головної й /video/.
   Будь-яке посилання з data-video="id" (і data-title, data-vertical) відкривається у вікні поверх сторінки.
   YouTube вантажиться лише після натискання; без JS посилання веде на YouTube. */
(function(){
  var css='.vpl{position:fixed;inset:0;z-index:12500;display:flex;flex-direction:column;justify-content:center;gap:16px;background:rgba(10,14,20,.94);font-family:inherit}.vpl[hidden]{display:none}'
  +'.vpl-f{flex:none;width:min(60rem,100%,calc((100vh - 190px)*16/9));aspect-ratio:16/9;margin:0 auto;background:#000}.vpl-f.v{width:min(100%,calc((100vh - 190px)*9/16));aspect-ratio:9/16}.vpl-f iframe{display:block;width:100%;height:100%;border:0}'
  +'.vpl p{margin:0;color:#fff;font-weight:600;font-size:1.1rem;line-height:1.25;text-align:center;padding:0 60px}'
  +'.vpl-x{position:absolute;z-index:1;top:calc(10px + env(safe-area-inset-top));right:12px;width:44px;height:44px;border:0;border-radius:50%;background:rgba(60,64,70,.85);color:#fff;font-size:1.6rem;line-height:1;cursor:pointer}'
  +'.vpl-r{display:flex;align-items:center;justify-content:center;flex:none;width:min(30rem,calc(100% - 20px));height:52px;margin:0 auto;border-radius:17px;background:#007AFF;color:#fff;font-weight:700;font-size:.95rem;text-decoration:none}'
  +'@media(max-height:500px){.vpl{gap:8px}.vpl p{display:none}.vpl-f{width:min(100%,calc((100vh - 76px)*16/9))}.vpl-f.v{width:min(100%,calc((100vh - 76px)*9/16))}.vpl-r{height:44px}}';
  var style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
  var box=document.createElement('div');box.className='vpl';box.hidden=true;box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby','vplTitle');
  box.innerHTML='<button class="vpl-x" type="button" aria-label="Закрити">×</button><div class="vpl-f"></div><p id="vplTitle"></p><a class="vpl-r" href="/#zayavka">ЗАЛИШИТИ ЗАЯВКУ</a>';
  document.body.appendChild(box);
  var x=box.querySelector('.vpl-x'),frame=box.querySelector('.vpl-f'),title=box.querySelector('p'),req=box.querySelector('.vpl-r'),last=null,overflow='';
  function open(a){
    var f=document.createElement('iframe');last=a;
    f.src='https://www.youtube-nocookie.com/embed/'+a.dataset.video+'?autoplay=1&playsinline=1&rel=0&hl=uk';
    f.title=a.dataset.title||'Відео';f.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';f.allowFullscreen=true;f.referrerPolicy='strict-origin-when-cross-origin';
    frame.className='vpl-f'+('vertical' in a.dataset?' v':'');frame.replaceChildren(f);title.textContent=a.dataset.title||'';
    overflow=document.body.style.overflow;box.hidden=false;document.body.style.overflow='hidden';x.focus({preventScroll:true});
    history.pushState({video:1},'');   /* щоб «назад» на телефоні закривало відео, а не сторінку */
  }
  function hide(){if(box.hidden)return;box.hidden=true;frame.replaceChildren();document.body.style.overflow=overflow;if(last)last.focus({preventScroll:true});}
  function close(){if(history.state&&history.state.video)history.back();else hide();}
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('[data-video]');
    if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();open(a);
  });
  x.addEventListener('click',close);
  box.addEventListener('click',function(e){if(e.target===box)close();});
  req.addEventListener('click',function(e){
    var launch=document.getElementById('requestLaunch');if(!launch)return;   /* на /video/ — перехід на головну */
    e.preventDefault();close();hide();launch.click();
  });
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!box.hidden)close();});
  window.addEventListener('popstate',hide);
  window.addEventListener('pageshow',function(e){if(e.persisted)hide();});
})();
