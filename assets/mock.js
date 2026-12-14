/* 固定收益 Excel 上機：上機模擬考（exam.html）
   從應用題與模擬題隨機抽題、可計時；作答時隱藏「提示」與「填入參考公式」，交卷後逐格對答案並顯示詳解。
   成績只存在這台裝置（localStorage）。 */
(function () {
  'use strict';
  const app = document.getElementById('mock-app'); if (!app || !window.APPBANK) return;
  const BANK = window.APPBANK, KEY = 'fixedincome:mock', $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const J = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const chName = n => n === 13 ? '第 13 章 模擬題' : `第 ${n} 章`;
  let timer = null;

  function setup() {
    clearInterval(timer);
    const chs = [...new Set(BANK.map(q => q.ch))].sort((a, b) => a - b), hist = J(KEY, []);
    app.innerHTML = '<section class="sec exam-setup"><h2>出一份上機模擬考</h2>' +
      '<div class="ex-row"><div class="ex-label">章節</div><div class="ex-chips" id="mkCh">' +
      chs.map(c => `<label class="chip"><input type="checkbox" value="${c}" checked><span>${chName(c)}<small>${BANK.filter(q => q.ch === c).length} 題</small></span></label>`).join('') +
      '</div><div class="ex-mini"><button type="button" data-a="all">全選</button><button type="button" data-a="none">全不選</button></div></div>' +
      '<div class="ex-row"><div class="ex-label">題數</div><div class="ex-chips">' + [1, 2, 3, 4].map((n, i) => `<label class="chip"><input type="radio" name="mkN" value="${n}"${i === 1 ? ' checked' : ''}><span>${n} 題</span></label>`).join('') + '</div></div>' +
      '<div class="ex-row"><div class="ex-label">時間</div><div class="ex-chips">' + [[0, '不計時'], [30, '30 分鐘'], [60, '60 分鐘'], [90, '90 分鐘']].map(([m, t], i) => `<label class="chip"><input type="radio" name="mkT" value="${m}"${i === 2 ? ' checked' : ''}><span>${t}</span></label>`).join('') + '</div></div>' +
      '<p class="ex-avail" id="mkAvail"></p><button type="button" class="ex-start" id="mkStart">開始</button></section>' +
      (hist.length ? '<section class="sec"><h2>最近的模擬考</h2><table class="ex-hist"><thead><tr><th>時間</th><th>題目</th><th>答對格數</th></tr></thead><tbody>' +
        hist.slice(0, 10).map(h => `<tr><td>${esc(h.t)}</td><td>${esc(h.r)}</td><td>${h.s} / ${h.n}（${Math.round(h.s / Math.max(1, h.n) * 100)}%）</td></tr>`).join('') + '</tbody></table></section>' : '') +
      '<section class="sec"><h2>題庫</h2><div class="table-wrap"><table><thead><tr><th>章</th><th>題目</th></tr></thead><tbody>' +
      BANK.map(q => `<tr><td>${chName(q.ch)}</td><td>${q.ch === 13 ? `<a href="ch13.html#xl-${q.k}">` : `<a href="ch${String(q.ch).padStart(2, '0')}.html#app-${q.k}">`}${esc(q.name)}　${esc(q.title)}</a></td></tr>`).join('') + '</tbody></table></div></section>';
    const pool = () => { const cs = $$('#mkCh input:checked').map(i => +i.value); return BANK.filter(q => cs.includes(q.ch)); };
    const upd = () => { const n = pool().length; $('#mkAvail').textContent = `符合條件的題目共 ${n} 題。`; $('#mkStart').disabled = !n; };
    app.onchange = upd; upd();
    $$('.ex-mini button', app).forEach(b => b.onclick = () => { $$('#mkCh input').forEach(i => i.checked = b.dataset.a === 'all'); upd(); });
    $('#mkStart').onclick = () => {
      const p = pool().slice(); for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
      run(p.slice(0, +$('input[name=mkN]:checked').value), +$('input[name=mkT]:checked').value);
    };
  }

  function run(qs, mins) {
    app.innerHTML = '<div class="ex-bar mk-bar"><span id="mkClock"></span><button type="button" class="ex-start mk-submit">交卷</button><button type="button" class="ex-quit">放棄並返回</button></div>' +
      qs.map((q, i) => `<article class="q app mk-q" data-k="${q.k}"><div class="q-meta"><h4>第 ${i + 1} 題</h4><span class="q-title">${esc(q.name)}　${esc(q.title)}</span></div>` +
        `<div class="q-text app-story"><p>${q.story}</p>` + (q.ask.length ? `<p class="app-ask-h">請在下面的工作表算出：</p><ol class="app-ask">${q.ask.map((a, i) => `<li>(${i + 1}) ${esc(a)}</li>`).join('')}</ol>` : '<p class="app-ask-h">請依工作表 A 欄列出的項目，依序算出每一個黃色格子。</p>') +
        `</div><div class="xl-block app-sheet"><div class="xl-head">Excel 工作表</div><div class="xl" data-sheet="mk-${q.k}"></div></div><div class="mk-result" hidden></div><div class="sol mk-sol" hidden>${q.sol}</div></article>`).join('') +
      '<div class="ex-submit-row"><button type="button" class="ex-start mk-submit">交卷</button></div>';
    qs.forEach(q => {
      const d = JSON.parse(JSON.stringify(window.SHEETS[q.k])); d.id = 'mk-' + q.k; delete d.xlsx;
      d.intro = '灰色是題目給的資料，黃色格子要自己寫公式；旁邊的空白格可以當計算紙。'; window.SHEETS[d.id] = d;
      try { localStorage.removeItem('xl:' + d.id); } catch (e) { }
    });
    $$('.xl', app).forEach(el => { window.XL.mount(el); $$('.xl-tools button', el).forEach(b => { if (/提示|填入參考公式/.test(b.textContent)) { b.hidden = true; b.dataset.mk = '1'; } }); });
    if (window.renderMathInElement) renderMathInElement(app, { delimiters: [{ left: '\\(', right: '\\)', display: false }], throwOnError: false });
    window.scrollTo(0, 0);
    let done = false;
    const end = mins ? Date.now() + mins * 60000 : 0, clock = $('#mkClock');
    const tick = () => { if (!end) { clock.textContent = '不計時'; return; } const s = Math.max(0, Math.round((end - Date.now()) / 1000)); clock.textContent = `剩下 ${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒`; clock.classList.toggle('mk-low', s < 300); if (!s && !done) submit(true); };
    tick(); timer = setInterval(tick, 1000);
    const submit = auto => {
      if (done) return; done = true; clearInterval(timer);
      let S = 0, N = 0; const names = [];
      $$('.mk-q', app).forEach(art => {
        const root = $('.xl', art), x = root._xl, d = window.SHEETS[root.dataset.sheet]; let ok = 0, tot = 0;
        for (const a in x.targets) { tot++; const v = x.M.value(a), e = x.expect[a]; if (x.M.get(a) === undefined || x.M.get(a) === '') continue;
          if (typeof e === 'number' ? (typeof v === 'number' && Math.abs(v - e) <= (d.tol ?? 1e-6) * Math.max(1, Math.abs(e))) : v === e) ok++; }
        $$('.xl-tools button', root).forEach(b => { if (b.dataset.mk) b.hidden = false; if (b.textContent === '檢查答案') b.click(); });
        const r = $('.mk-result', art); r.hidden = false; r.className = 'mk-result ' + (ok === tot ? 'mk-good' : 'mk-bad');
        r.innerHTML = `<b>${ok} / ${tot} 格正確</b>（紅框的格子是錯的或沒填）。詳解如下：`;
        $('.mk-sol', art).hidden = false; S += ok; N += tot; names.push($('.q-title', art).textContent.split('　')[0]);
      });
      $$('.mk-submit', app).forEach(b => b.remove());
      const bar = $('.mk-bar', app); bar.insertAdjacentHTML('afterbegin', `<b class="mk-score">${auto ? '時間到，已自動交卷。' : ''}答對 ${S} / ${N} 格（${Math.round(S / Math.max(1, N) * 100)}%）</b>`);
      const h = J(KEY, []); const t = new Date(); h.unshift({ t: `${t.getMonth() + 1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`, r: names.join('、'), s: S, n: N }); put(KEY, h.slice(0, 30));
      $('.ex-quit', app).textContent = '再出一份';
      window.scrollTo(0, 0);
    };
    $$('.mk-submit', app).forEach(b => b.onclick = () => submit(false));
    $('.ex-quit', app).onclick = () => { if (done || confirmQuit()) setup(); };
  }
  function confirmQuit() { const b = $('.ex-quit', app); if (b.dataset.sure) return true; b.dataset.sure = '1'; b.textContent = '再按一次確定放棄'; setTimeout(() => { b.textContent = '放棄並返回'; delete b.dataset.sure; }, 3000); return false; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
