/* 案件核心：不碰畫面。輸入操作與當下時間，輸出彙整表、時間軸、提醒與複製文字。 */
(function (root) {
  function createCore(config) {
    const itemOf = key => config.items.find(i => i.key === key);
    const visible = () => config.items.filter(i => i.show);
    const MIN = 60000;

    const newCase = () => ({ events: [], nextId: 1, q: null, muted: false, alerted: [] });
    const ofKey = (s, key) => s.events.filter(e => e.key === key);
    const last = list => list[list.length - 1];
    const statusEvents = s => s.events.filter(e => itemOf(e.key)?.kind === 'status');
    const status = s => last(statusEvents(s))?.key === 'rosc' ? 'rosc' : 'ohca';

    const hhmm = t => {
      const d = new Date(t);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };
    const ago = (t, now) => {
      const m = Math.floor((now - t) / MIN);
      return m < 1 ? '剛剛' : m + ' 分前';
    };
    const mmss = ms => {
      const sec = Math.max(0, Math.ceil(ms / 1000));
      return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
    };

    // 某筆紀錄可選的步驟。第一筆有間隔設定的藥物會多一步 Q。
    function stepsFor(s, ev) {
      const item = itemOf(ev.key);
      if (item.steps) return item.steps;
      if (item.interval && ofKey(s, ev.key)[0]?.id === ev.id) {
        return [{ field: 'q', title: item.interval.title,
          options: item.interval.options.map(n => ({ value: n, label: 'Q' + n, hint: `每 ${n} 分鐘` })) }];
      }
      return [];
    }
    const valueOf = (s, ev, field) => field === 'q' ? s.q : ev.data[field];

    function record(s, key, now) {
      const item = itemOf(key);
      const prev = last(ofKey(s, key));
      if (prev && Math.abs(now - prev.t) < config.debounceMs) return { state: s, ignored: 'debounce' };
      if (item.kind === 'status' && last(statusEvents(s))?.key === key) {
        return { state: s, ignored: 'same-status', notice: `目前已是 ${key === 'rosc' ? 'ROSC' : 'OHCA'}，未重複記錄` };
      }
      const ev = { id: s.nextId, key, t: now, data: {} };
      const state = { ...s, nextId: s.nextId + 1, events: [...s.events, ev] };
      if (item.interval && state.q == null) state.q = item.interval.default;
      return { state, event: ev, steps: stepsFor(state, ev) };
    }

    function setOption(s, id, field, value) {
      if (field === 'q') return { ...s, q: value };
      return { ...s, events: s.events.map(e => e.id === id ? { ...e, data: { ...e.data, [field]: value } } : e) };
    }

    // 刪除一筆會一併移除的紀錄 id（避免留下連續兩筆相同狀態）
    function removalIds(s, id) {
      const ids = [id];
      let prevKey = null;
      for (const e of statusEvents(s)) {
        if (e.id === id) continue;
        if (e.key === prevKey) ids.push(e.id); else prevKey = e.key;
      }
      return ids;
    }
    function remove(s, id) {
      const ids = removalIds(s, id);
      const state = { ...s, events: s.events.filter(e => !ids.includes(e.id)) };
      const timed = config.items.find(i => i.interval);
      if (timed && !ofKey(state, timed.key).length) state.q = null;
      return state;
    }

    // 目前有效的計時。ROSC 期間沒有任何計時。
    function timers(s) {
      if (status(s) === 'rosc') return {};
      const out = {};
      const re = last(ofKey(s, 'rearrest'));
      const rh = last(ofKey(s, 'rhythm'));
      const base = [re, rh].filter(Boolean).sort((a, b) => s.events.indexOf(a) - s.events.indexOf(b)).pop();
      if (base) out.rhythm = { due: base.t + config.rhythmMinutes * MIN, id: base.id };
      const timed = config.items.find(i => i.interval);
      const dose = timed && last(ofKey(s, timed.key));
      if (dose && (!re || s.events.indexOf(dose) > s.events.indexOf(re))) {
        const due = dose.t + s.q * MIN;
        out[timed.key] = { due, warn: due - timed.interval.warnSeconds * 1000, id: dose.id + ':' + s.q };
      }
      return out;
    }
    const level = (tm, now) => !tm ? null : now >= tm.due ? 'due' : tm.warn && now >= tm.warn ? 'warn' : null;

    // 回傳這一刻該響的提醒，每個只會出現一次
    function checkAlerts(s, now) {
      const fire = [], keys = [];
      for (const [key, tm] of Object.entries(timers(s))) {
        const lv = level(tm, now);
        if (!lv) continue;
        const k = `${key}:${lv}:${tm.id}`;
        if (s.alerted.includes(k)) continue;
        keys.push(k);
        fire.push({ key, level: lv });
      }
      return { state: keys.length ? { ...s, alerted: [...s.alerted, ...keys] } : s, fire };
    }

    const dash = v => v == null ? '—' : v;
    function describe(s, ev) {
      const item = itemOf(ev.key), n = ofKey(s, ev.key).findIndex(e => e.id === ev.id) + 1;
      if (item.kind === 'rhythm') {
        const shocks = ofKey(s, ev.key).filter(e => e.data.shock === true);
        const sh = ev.data.shock;
        return `${item.abbr} ${dash(ev.data.rhythm)}｜` +
          (sh === true ? `電擊 #${shocks.findIndex(e => e.id === ev.id) + 1}` : sh === false ? '不電擊' : '電擊 —');
      }
      if (item.kind === 'drug') {
        const dose = item.everyDose || item.doses?.[n - 1];
        return `${item.abbr} #${n}` + (dose ? ' ' + dose : '') + (item.interval && n === 1 ? ` (Q${s.q})` : '');
      }
      if (item.kind === 'airway') return `${item.abbr} ${dash(ev.data.size)} / Fix ${dash(ev.data.fix)}`;
      return item.abbr;
    }

    function summary(s, now) {
      const rows = [], tm = timers(s);
      const row = (key, label, list, detail, extra = {}) => {
        const l = last(list);
        rows.push({ key, label, count: list.length, detail: l ? detail(l) : '–', ago: l ? ago(l.t, now) : '', level: null, ...extra });
      };
      const st = last(statusEvents(s));
      rows.push({ key: 'status', label: '狀態', count: 0, detail: st ? `${st.key === 'rosc' ? 'ROSC' : 'Re-arrest'} ${hhmm(st.t)}` : '–',
        ago: st ? ago(st.t, now) : '', level: null });
      // 藥物排在一起，Endo 放最後
      const ordered = [...visible()].sort((a, b) => (a.kind === 'airway') - (b.kind === 'airway'));
      for (const item of ordered) {
        if (item.kind === 'status') continue;
        const list = ofKey(s, item.key);
        if (item.kind === 'rhythm') {
          row('rhythm', item.abbr, list, e => dash(e.data.rhythm), { level: level(tm.rhythm, now) });
          row('shock', '電擊', list.filter(e => e.data.shock === true), e => hhmm(e.t));
        } else if (item.interval) {
          const t = tm[item.key];
          row(item.key, item.abbr, list, e => {
            if (t) return now >= t.due ? `已到時 (Q${s.q})` : `下一劑 ${mmss(t.due - now)}`;
            return status(s) === 'rosc' ? hhmm(e.t) : '待重新給藥';
          }, { level: level(t, now) });
        } else if (item.kind === 'airway') {
          row(item.key, item.abbr, list, e => `${dash(e.data.size)} / Fix ${dash(e.data.fix)}`);
        } else row(item.key, item.abbr, list, e => hhmm(e.t));
      }
      return rows;
    }

    const timeline = s => s.events.map(e => ({ id: e.id, key: e.key, time: hhmm(e.t), text: describe(s, e) })).reverse();

    function toText(s) {
      const lines = timeline(s).reverse().map(r => `${r.time} ${r.text}`);
      const totals = [];
      const shocks = s.events.filter(e => e.data.shock === true).length;
      if (shocks) totals.push(`電擊 ${shocks}`);
      for (const i of config.items) if (i.kind === 'drug' && ofKey(s, i.key).length) totals.push(`${i.abbr} ${ofKey(s, i.key).length}`);
      if (totals.length) lines.push('總計：' + totals.join('、'));
      return lines.join('\n');
    }

    const isExpired = (s, now) => s.events.length > 0 && now - last(s.events).t > config.expireMs;

    // 還原暫存；逾時、空白或損壞都回到新案件
    function restore(json, now) {
      try {
        const s = JSON.parse(json);
        if (!s || !Array.isArray(s.events) || !s.events.length || !Array.isArray(s.alerted)) return newCase();
        if (!s.events.every(e => itemOf(e.key) && e.data && Number.isFinite(e.t))) return newCase();
        return isExpired(s, now) ? newCase() : s;
      } catch { return newCase(); }
    }

    return { newCase, record, setOption, remove, removalIds, stepsFor, valueOf, status, checkAlerts,
      summary, timeline, describe, toText, isExpired, restore, visible };
  }
  if (typeof module !== 'undefined') module.exports = createCore; else root.createCore = createCore;
})(this);
