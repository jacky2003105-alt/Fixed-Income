/* 固收講義：共用 site.js 之外的補充。展示式太寬時先縮小字級塞進版面（最多縮到 72%），再不夠才橫向捲動。 */
(function () {
  'use strict';
  function fitMath() {
    document.querySelectorAll('.katex-display').forEach(function (d) {
      var k = d.querySelector('.katex'); if (!k || !d.clientWidth) return;
      k.style.fontSize = '';
      var r = d.clientWidth / Math.max(d.scrollWidth, k.scrollWidth);
      if (r < 1) k.style.fontSize = (parseFloat(getComputedStyle(k).fontSize) * Math.max(0.72, r * 0.98)).toFixed(2) + 'px';
    });
  }
  var t;
  window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(fitMath, 150); });
  window.addEventListener('load', fitMath);
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.toggle, .toggle-all')) setTimeout(fitMath, 0); });
  window.IFRS_FIT = fitMath;
})();
