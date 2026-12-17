/*
 * 設定清單：增加藥物、調整劑量或提醒時間，只需要改這個檔案。
 * 任何檔案有修改時，請把這裡的 version 和 sw.js 的 VERSION 一起加 1，手機才會更新（兩者必須相同，測試會檢查）。
 *
 * 增加藥物：在 items 複製一行 kind: 'drug' 修改即可。
 *   name  按鈕上的學名全名
 *   abbr  彙整表、時間軸的縮寫
 *   doses 依第 1、2、3… 次的預設劑量；everyDose 則是每次都相同
 *   show  true 顯示、false 隱藏
 *   timed: true 的藥才會啟動並重新起算給藥倒數（目前只有 Epi）；其他藥只記錄
 *   countdown 該藥自己的倒數：minutes 總長，warnMinutes 剩幾分鐘時提示；時間到即移除警示
 */
(function (root) {
  const config = {
    version: 13,
    items: [
      {
        key: 'rhythm', kind: 'rhythm', name: '心律分析', abbr: '心律', show: true, wide: true,
        steps: [
          { field: 'rhythm', title: '心律', options: [
            { value: 'VF', label: 'VF' }, { value: 'pVT', label: 'pVT' },
            { value: 'PEA', label: 'PEA' }, { value: 'Asystole', label: 'Asystole' } ] },
          { field: 'shock', title: '是否電擊', options: [
            { value: true, label: '電擊' }, { value: false, label: '不電擊' } ] },
        ],
      },
      {
        key: 'epi', kind: 'drug', name: 'Epinephrine', abbr: 'Epi', show: true, everyDose: '1mg', timed: true,
      },
      {
        key: 'endo', kind: 'airway', name: 'Endo', abbr: 'Endo', show: true,
        steps: [
          { field: 'size', title: '號數', options: ['6.0', '6.5', '7.0', '7.5', '8.0'].map(v => ({ value: v, label: v })) },
          { field: 'fix', title: 'Fix（cm）', options: [19, 20, 21, 22, 23].map(v => ({ value: v, label: String(v) })) },
        ],
      },
      { key: 'amio', kind: 'drug', name: 'Amiodarone', abbr: 'Amio', show: true, doses: ['300mg', '150mg'] },
      { key: 'txa', kind: 'drug', name: 'Tranexamic Acid', abbr: 'TXA', show: true, doses: ['1g'],
        countdown: { minutes: 10, warnMinutes: [3, 1] } },
      // 預留，不顯示
      { key: 'ivio', kind: 'simple', name: 'IV/IO 建立', abbr: 'IV/IO', show: false },
      { key: 'rosc', kind: 'status', name: 'ROSC', abbr: 'ROSC', show: true },
      { key: 'rearrest', kind: 'status', name: 'Re-arrest (OHCA)', abbr: 'Re-arrest (OHCA)', show: true },
    ],
    // 給藥倒數：第一次給 timed 藥物時選擇間隔（分鐘）
    drugTimer: { title: '給藥間隔', options: [3, 4, 5], default: 3, warnSeconds: 30 },
    rhythmMinutes: 2,        // 心律分析提醒
    debounceMs: 1000,        // 同一按鈕防連按
    undoMs: 5000,            // 復原提示停留時間
    endHoldMs: 2000,         // 長按結束
    expireMs: 3 * 3600000,   // 最後一筆紀錄後多久自動清除
  };
  if (typeof module !== 'undefined') module.exports = config; else root.OHCA_CONFIG = config;
})(this);
