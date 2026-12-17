/* 畫面層：顯示核心輸出，處理觸控、視窗、聲音與螢幕常亮。 */
(function () {
  const cfg = window.OHCA_CONFIG, core = createCore(cfg);
  const KEY = 'ohca-tactical-case';
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const store = {
    get() { try { return localStorage.getItem(KEY); } catch { return null; } },
    set(s) { try { s.events.length ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch {} },
  };

  let state = core.restore(store.get(), Date.now());
  store.set(state); // 逾時的舊案立即從手機移除

  function commit(next) { state = next; store.set(state); render(); }

  /* ---------- 聲音 ---------- */
  let audio = null, soundEnd = 0;
  function unlockAudio() {
    try {
      if (!audio) {
        if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone 靜音撥桿開啟時仍可出聲
        audio = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch {}
  }
  function beep(freq, count, len) {
    if (state.muted) return;
    navigator.vibrate?.(Array(count).fill([200, 120]).flat());
    if (!audio || audio.state !== 'running') return;
    let t = Math.max(audio.currentTime + 0.02, soundEnd);
    for (let i = 0; i < count; i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.35, t); g.gain.setValueAtTime(0.35, t + len - 0.02); g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
      t += len + 0.13;
    }
    soundEnd = t + 0.35;
  }
  function playAlert({ key, level }) {
    if (key === 'rhythm') beep(620, 2, 0.28);
    else if (level === 'warn') beep(1050, 1, 0.12);
    else beep(1050, 3, 0.2);
  }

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

  $('mute').onclick = () => { state = { ...state, muted: !state.muted }; store.set(state); render(); if (!state.muted) { unlockAudio(); } };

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
    if (core.isExpired(state, now)) { closeSheet(); commit(core.newCase()); }
    const r = core.checkAlerts(state, now);
    // 聲音尚未啟用時先保留，等第一次觸碰後再響
    if (r.fire.length && (state.muted || audio?.state === 'running')) { state = r.state; store.set(state); r.fire.forEach(playAlert); }
    renderSummary(now);
  }

  document.addEventListener('click', () => { unlockAudio(); keepAwake(); }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { keepAwake(); tick(); } });

  render(); tick(); setInterval(tick, 1000); keepAwake();
  if (state.events.length) notice('已接續紀錄，點一下畫面啟用聲音', null, 8000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
