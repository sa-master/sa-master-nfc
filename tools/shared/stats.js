/* Лічильник активності (GoatCounter, без cookie). Статистику бачить лише власник кабінету: https://sa-master.goatcounter.com
   2026-12-21: замість count.js — «піксель» GoatCounter (офіційний спосіб без JS). Передаємо лише шлях сторінки БЕЗ параметрів
   (?id=…&k=… у Паспорті, ?request=…&token в et.app — секрети, їх не передаємо) і домен, звідки прийшли.
   Події: SMStats.event("назва") — окремий рядок у звіті GoatCounter. Відкат: повернути попередню версію файлу. */
(function(){
  var END = "https://sa-master.goatcounter.com/count";
  function hit(path, title, isEvent){
    try{
      var ref = ""; try{ ref = document.referrer ? new URL(document.referrer).origin : ""; }catch(e){}
      var q = "?p=" + encodeURIComponent(path) + "&t=" + encodeURIComponent(title || "") + "&e=" + (isEvent ? "true" : "false")
            + (ref && !isEvent ? "&r=" + encodeURIComponent(ref) : "") + "&rnd=" + Math.random().toString(36).slice(2);
      var img = new Image(); img.referrerPolicy = "strict-origin"; img.src = END + q;   /* лише домен, без шляху й параметрів */
    }catch(e){}
  }
  /* Телефон власника: позначку ставить stats.html після успішного відкриття статистики. Не рахуємо його перегляди
     (сторінки, відео, відкриття Паспорта), а справи — кошториси, Паспорти, звіти — рахуємо, як і раніше. */
  var own = false; try{ own = localStorage.getItem("sa_stats_own") === "1"; }catch(e){}
  /* et.app на екрані «Додому» має окреме сховище — там власника впізнаємо за входом адміністратора */
  if(!own) try{ own = JSON.parse(localStorage.getItem("sacloud_session")).user.access.admin === true; }catch(e){}
  window.SMStats = { event: function(name){ if(own && /^(video-|pasport-vidkryv-klient$)/.test(name)) return; hit(name, name, true); } };
  if(/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;   /* локальні перевірки не рахуємо */
  if(!own) hit(location.pathname, document.title, false);
})();
