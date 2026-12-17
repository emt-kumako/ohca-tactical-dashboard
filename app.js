/* 畫面層：顯示核心輸出，處理觸控、視窗、聲音與螢幕常亮。 */
(function () {
  const cfg = window.OHCA_CONFIG, core = createCore(cfg);
  const KEY = 'ohca-tactical-case', UPDATED = 'ohca-tactical-updated';
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const store = {
    get() { try { return localStorage.getItem(KEY); } catch { return null; } },
    set(s) { try { s.events.length ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch {} },
  };

  let state = core.restore(store.get(), Date.now());
  store.set(state); // 逾時的舊案立即從手機移除

  function commit(next) { state = next; store.set(state); render(); }

  /* ---------- 聲音 ----------
     手機瀏覽器會在閒置數分鐘後停掉音訊，所以案件進行中持續播放聽不見的聲音，
     提醒時換成嗶聲、播完再換回來。同一個 audio 元素只要被觸碰啟用過，之後就能自動播放。 */
  function makeWav(freq, count, len) {
    const rate = 22050, gap = 0.13, total = Math.round(rate * (freq ? 0.05 + count * (len + gap) : 2));
    const v = new DataView(new ArrayBuffer(44 + total * 2));
    const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + total * 2, true); str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, total * 2, true);
    for (let i = 0; i < total; i++) {
      let x = i % 2; // 聽不見的最小振幅
      if (freq) {
        const t = i / rate - 0.05, n = Math.floor(t / (len + gap)), u = t - n * (len + gap);
        const env = t < 0 || n >= count || u > len ? 0 : Math.min(1, u / 0.005, (len - u) / 0.01);
        x = env * 24000 * Math.sign(Math.sin(2 * Math.PI * freq * u));
      }
      v.setInt16(44 + i * 2, x, true);
    }
    return URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
  }
  const SOUND = {
    idle: makeWav(0),
    rhythm: makeWav(620, 2, 0.28),
    warn: makeWav(1050, 1, 0.15),
    due: makeWav(1050, 3, 0.22),
    count1: makeWav(820, 1, 0.4), // 藥物獨立倒數的第 1、2 次提示
    count2: makeWav(820, 2, 0.4),
  };
  const BUZZ = { rhythm: 2, warn: 1, due: 3, count1: 1, count2: 2 };
  const player = new Audio();
  let queue = [], beeping = false, unlocked = false;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {} // iPhone 靜音模式仍可出聲

  function start(name) {
    beeping = name !== 'idle';
    player.loop = !beeping;
    player.src = SOUND[name];
    return player.play().then(() => { unlocked = true; }).catch(e => {
      if (e.name === 'AbortError') return; // 被下一個聲音取代
      beeping = false; unlocked = false;
      if (name !== 'idle') queue.unshift(name); // 沒響成功就保留，觸碰後補響
    });
  }
  const playNext = () => start(queue.shift() || 'idle');
  player.addEventListener('ended', playNext);
  // 需在觸碰時呼叫；已在播放就不動作
  function unlockAudio() { if (!state.muted && player.paused) playNext(); }
  function stopAudio() { queue = []; beeping = false; player.pause(); }
  function playAlert(name) {
    navigator.vibrate?.(Array(BUZZ[name]).fill([200, 120]).flat());
    queue.push(name);
    if (!beeping) playNext();
  }
  const alertSound = ({ key, level, stage }) => stage ? 'count' + Math.min(stage, 2) : key === 'rhythm' ? 'rhythm' : level;

  /* ---------- 螢幕常亮 ---------- */
  let wake = null, wakePending = false;
  async function keepAwake() {
    if (wake || wakePending || !navigator.wakeLock || document.hidden) return;
    wakePending = true;
    try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch {}
    wakePending = false;
  }

  /* ---------- 提示與復原 ---------- */
  let noticeTimer = 0, undoId = null;
  function notice(text, eventId = null, ms = cfg.undoMs) {
    clearTimeout(noticeTimer);
    undoId = eventId;
    $('notice-text').textContent = text;
    $('undo').hidden = eventId == null;
    if (text) noticeTimer = setTimeout(() => notice(''), ms);
  }
  const noticeRecorded = id => {
    const ev = state.events.find(e => e.id === id);
    if (ev) notice('已記錄 ' + core.describe(state, ev), id);
  };
  $('undo').onclick = () => {
    if (undoId == null) return;
    const id = undoId;
    commit(core.remove(state, id));
    notice('已復原', null, 2000);
  };

  /* ---------- 視窗 ---------- */
  let sheetOpenedAt = 0, returnFocus = null;
  function openSheet(title, compact, body, foot) {
    if ($('sheet').hidden) returnFocus = document.activeElement;
    $('sheet-title').textContent = title;
    $('sheet-body').className = compact ? 'compact' : '';
    $('sheet-body').replaceChildren(...body);
    $('sheet-foot').replaceChildren(...foot);
    document.documentElement.style.setProperty('--head-h', $('header').offsetHeight + 'px');
    $('sheet').hidden = false;
    document.querySelector('main').inert = true;
    $('sheet-title').focus({ preventScroll: true });
    sheetOpenedAt = performance.now();
  }
  function closeSheet() {
    $('sheet').hidden = true;
    document.querySelector('main').inert = false;
    returnFocus?.isConnected && returnFocus.focus({ preventScroll: true });
  }
  // 視窗剛出現時忽略點擊，避免連按誤選
  $('sheet').addEventListener('click', e => { if (performance.now() - sheetOpenedAt < 300) { e.stopPropagation(); e.preventDefault(); } }, true);

  function optionGrid(step, current, pick) {
    const grid = el('div', { className: 'options' });
    for (const o of step.options) {
      const b = el('button', { type: 'button', onclick: () => pick(o.value) }, o.label);
      if (o.hint) b.append(el('small', {}, o.hint));
      if (step.field === 'shock' && o.value === true) b.dataset.tone = 'shock';
      if (current !== undefined) b.setAttribute('aria-pressed', String(current === o.value));
      grid.append(b);
    }
    return grid;
  }

  function runSteps(id, name, steps, i = 0) {
    if (i >= steps.length) { closeSheet(); noticeRecorded(id); return; }
    const step = steps[i], next = () => runSteps(id, name, steps, i + 1);
    openSheet(`${name}：${step.title}`, false,
      [optionGrid(step, undefined, v => { commit(core.setOption(state, id, step.field, v)); next(); })],
      [el('button', { type: 'button', className: 'danger', onclick: () => { commit(core.remove(state, id)); closeSheet(); notice('已取消這筆紀錄', null, 2000); } }, '取消這筆'),
        el('button', { type: 'button', onclick: next }, '略過')]);
  }

  function editEvent(id) {
    const ev = state.events.find(e => e.id === id);
    if (!ev) return;
    notice('');
    const body = [];
    for (const step of core.stepsFor(state, ev)) {
      body.push(el('h3', {}, step.title), optionGrid(step, core.valueOf(state, ev, step.field) ?? null, v => {
        commit(core.setOption(state, id, step.field, v)); editEvent(id); sheetOpenedAt = 0;
      }));
    }
    if (core.removalIds(state, id).length > 1) body.push(el('p', { className: 'warn-text' }, '刪除這筆時，後面一筆重複的狀態紀錄也會一併刪除。'));
    const t = core.timeline(state).find(r => r.id === id);
    openSheet(`${t.time} ${t.text}`, true, body, [
      el('button', { type: 'button', className: 'danger', onclick: () => { commit(core.remove(state, id)); closeSheet(); notice('已刪除', null, 2000); } }, '刪除'),
      el('button', { type: 'button', onclick: closeSheet }, '完成')]);
  }

  /* ---------- 重新開啟：接續或新案件 ----------
     只在頁面載入時詢問。選擇前紀錄保留、倒數照常；確認清除後才刪除。 */
  let resumeAgo = null;
  function lastRecordInfo() {
    const r = core.lastRecord(state, Date.now());
    resumeAgo = el('strong', {}, r.ago);
    return el('div', { className: 'last-record' }, el('span', {}, '最後一筆'), resumeAgo, el('p', {}, `${r.time} ${r.text}`));
  }
  function askResume() {
    openSheet('有未結束的紀錄', false, [lastRecordInfo(), el('div', { className: 'options' },
      el('button', { type: 'button', className: 'resume', onclick: () => { resumeAgo = null; closeSheet(); notice('已接續紀錄', null, 3000); } }, '接續'),
      el('button', { type: 'button', onclick: confirmNewCase }, '新案件'))], []);
  }
  function confirmNewCase() {
    openSheet('清除上一案，開始新案件？', false, [lastRecordInfo(), el('p', { className: 'warn-text' }, `上一案共 ${state.events.length} 筆紀錄會全部清除，無法復原。`)], [
      el('button', { type: 'button', className: 'danger', onclick: () => {
        resumeAgo = null; closeSheet(); stopAudio(); commit(core.newCase()); notice('已清除上一案，可開始記錄', null, 3000);
      } }, '清除並開始'),
      el('button', { type: 'button', onclick: askResume }, '返回')]);
  }

  /* ---------- 按鈕 ---------- */
  function press(item) {
    const r = core.record(state, item.key, Date.now());
    if (r.ignored) { if (r.notice) notice(r.notice, null, 3000); return; }
    commit(r.state);
    navigator.vibrate?.(30);
    if (r.steps.length) { notice(''); runSteps(r.event.id, item.name, r.steps); } else noticeRecorded(r.event.id);
  }
  for (const item of core.visible()) {
    $('buttons').append(el('button', { type: 'button', className: `${item.kind} ${item.key}${item.wide ? ' wide' : ''}`, onclick: () => press(item) }, item.name));
  }

  $('mute').onclick = () => { state = { ...state, muted: !state.muted }; store.set(state); render(); if (state.muted) stopAudio(); else playAlert('warn'); }; // 開啟時響一聲，可確認音量

  /* ---------- 深色／白底高對比 ----------
     偏好存在手機，結束案件不會重設。 */
  function showTheme() {
    const light = document.documentElement.dataset.theme === 'light';
    $('theme').setAttribute('aria-label', light ? '切換為深色畫面' : '切換為白底高對比畫面');
    document.querySelector('meta[name="theme-color"]').content = light ? '#ffffff' : '#2b3642';
  }
  $('theme').onclick = () => {
    const root = document.documentElement, light = root.dataset.theme !== 'light';
    if (light) root.dataset.theme = 'light'; else delete root.dataset.theme;
    try { localStorage.setItem('ohca-tactical-theme', light ? 'light' : 'dark'); } catch {}
    showTheme();
  };
  showTheme();

  /* ---------- 複製與結束 ---------- */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = el('textarea', { value: text, readOnly: true });
    ta.style.cssText = 'position:fixed;top:0;opacity:0;-webkit-user-select:text;user-select:text';
    document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove(); return ok;
  }
  $('copy').onclick = async () => notice(await copyText(core.toText(state)) ? '已複製文字' : '無法複製，請改用截圖', null, 3000);

  const end = $('end'); let holdTimer = 0;
  end.style.setProperty('--hold', cfg.endHoldMs + 'ms');
  const holdStart = () => {
    if (end.disabled || holdTimer) return;
    end.classList.add('holding');
    holdTimer = setTimeout(() => {
      holdStop();
      commit(core.newCase());
      notice('案件已結束，紀錄已清除', null, 3000);
      $('records').scrollTop = 0;
    }, cfg.endHoldMs);
  };
  const holdStop = () => { clearTimeout(holdTimer); holdTimer = 0; end.classList.remove('holding'); };
  end.addEventListener('pointerdown', holdStart);
  for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) end.addEventListener(t, holdStop);
  end.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); holdStart(); } });
  end.addEventListener('keyup', holdStop);
  end.addEventListener('contextmenu', e => e.preventDefault());

  /* ---------- 顯示 ---------- */
  function renderSummary(now) {
    $('summary').tBodies[0].replaceChildren(...core.summary(state, now).map(r =>
      el('tr', { className: r.level || '' },
        el('th', { scope: 'row' }, r.label),
        el('td', { className: 'count' }, r.count ? '×' + r.count : ''),
        el('td', { className: 'detail' }, r.detail),
        el('td', { className: 'ago' }, r.ago))));
  }
  function render() {
    renderSummary(Date.now());
    $('timeline').replaceChildren(...core.timeline(state).map(r => el('li', {},
      el('button', { type: 'button', onclick: () => editEvent(r.id) },
        el('time', {}, r.time), el('span', { className: 'text' }, r.text), el('span', { className: 'edit' }, '修改')))));
    const none = !state.events.length;
    $('empty').hidden = !none;
    $('copy').disabled = end.disabled = none;
    $('mute').textContent = state.muted ? '🔇' : '🔊';
    $('mute').setAttribute('aria-pressed', String(state.muted));
    $('mute').setAttribute('aria-label', state.muted ? '已靜音，點一下開啟聲音' : '聲音開啟中，點一下靜音');
  }
  function tick() {
    const now = Date.now(), d = new Date(now);
    $('clock').textContent = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    if (core.isExpired(state, now)) { resumeAgo = null; closeSheet(); commit(core.newCase()); }
    const r = core.checkAlerts(state, now);
    if (!state.events.length) { if (!beeping && !player.paused) stopAudio(); }
    else if (unlocked && !state.muted && player.paused) playNext(); // 被來電等中斷後恢復
    // 尚未選擇接續或聲音尚未啟用時先保留，之後再響
    if (r.fire.length && !resumeAgo) {
      if (state.muted || unlocked) {
        state = r.state; store.set(state);
        if (!state.muted) r.fire.forEach(a => playAlert(alertSound(a)));
      } else notice('提醒時間到，點一下畫面啟用聲音', null, 3000);
    }
    renderSummary(now);
    if (resumeAgo) resumeAgo.textContent = core.lastRecord(state, now).ago;
  }

  document.addEventListener('click', () => { unlockAudio(); keepAwake(); }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { keepAwake(); tick(); } });

  // 剛按下更新而重新載入：直接接續，不詢問
  let justUpdated = false;
  try { justUpdated = sessionStorage.getItem(UPDATED) === '1'; sessionStorage.removeItem(UPDATED); } catch {}
  if (state.events.length && !justUpdated) askResume();
  render(); tick(); setInterval(tick, 1000); keepAwake();
  if (justUpdated) notice(`已更新為 v${cfg.version}` + (state.events.length ? '，點一下畫面啟用聲音' : ''), null, 8000);

  /* ---------- 版本與更新 ----------
     新版在背景下載完成後會接手離線層；它的版本與本頁不同，就顯示更新鈕。
     不會自動重新載入；不按的話，下次開啟即為新版。 */
  $('version').textContent = '版本 v' + cfg.version;
  $('update').onclick = () => {
    // 還沒選擇接續或新案件時不做記號，更新後會再問一次
    if (!resumeAgo) try { sessionStorage.setItem(UPDATED, '1'); } catch {}
    location.reload();
  };
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const sw = navigator.serviceWorker;
    const askVersion = () => sw.controller?.postMessage('version');
    sw.addEventListener('message', e => { if (e.data?.version) $('update').hidden = e.data.version === cfg.version; });
    sw.addEventListener('controllerchange', askVersion);
    sw.startMessages?.();
    askVersion();
    let checkedAt = Date.now();
    sw.register('sw.js').then(reg => document.addEventListener('visibilitychange', () => {
      // 主畫面 App 常從背景返回而不重新載入，所以返回時也檢查，最多每 10 分鐘一次
      if (document.hidden || Date.now() - checkedAt < 600000) return;
      checkedAt = Date.now();
      reg.update().catch(() => {});
    })).catch(() => {});
  }
})();
