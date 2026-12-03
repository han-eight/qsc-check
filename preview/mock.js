// プレビュー用：google.script.run の代わりに、12月シートと同じ内容のダミーデータで動かす
(function () {
  var V = ['○ 良い', '△ まあまあ', '× 悪い', 'ー（未選択）'];
  function items(rows) { return rows.map(function (r) { return { row: r[0], code: r[1], title: r[2], values: r[3] }; }); }
  var sheet = {
    month: '2026年12月', store: '南大門', manager: '店長A', target: '90.0%', checkerRow: 15,
    weeks: [{label:'1週',checker:'スタッフA'},{label:'2週',checker:'スタッフC'},{label:'3週',checker:'ー（未選択）'},{label:'4週',checker:''},{label:'5週',checker:''}],
    categories: [
      { name: '店舗環境・基本チェック', items: items([[17,'外-1','外観チェック',['○ 良い','○ 良い','△ まあまあ','○ 良い','○ 良い']],[18,'外-2','内装椅子の並びチェック',['△ まあまあ','△ まあまあ','','','']]]) },
      { name: '【Q】Quality（品質管理）', items: items([[20,'Q-1','食材の鮮度・賞味期限管理（先入れ先出しの徹底）',['○ 良い','○ 良い','','','']],[21,'Q-2','調理温度・提供温度の基準遵守（適正温度での提供）',['△ まあまあ','○ 良い','','','']],[22,'Q-3','レシピ・盛り付け・分量基準の遵守',['○ 良い','○ 良い','','','']],[23,'Q-4','提供時間（スピード）の基準達成',['× 悪い','','','○ 良い','']],[24,'Q-5','商品・備品の欠品チェックと補充状況',['○ 良い','','','','']],[25,'Q-6','試食・品質チェック（味・見た目）の実施',['○ 良い','','','','']],[26,'Q-7','冷蔵・冷凍庫の温度管理と記録（適正温度帯の維持）',['△ まあまあ','','','','']]]) },
      { name: '【S】Service（サービス）', items: items([[28,'S-1','明るく元気な挨拶とアイコンタクト（入退店時）',['○ 良い','','','','']],[29,'S-2','身だしなみ・清潔なユニフォームの着用',['○ 良い','','','','']],[30,'S-3','笑顔・丁寧な言葉遣いとクッション言葉の活用',['○ 良い','','','','']],[31,'S-4','お客様のニーズへの先読み・迅速な対応',['○ 良い','','','','']],[32,'S-5','オーダーの正確な復唱と提供時の配慮',['○ 良い','','','','']],[33,'S-6','クレーム・ご指摘発生時の迅速かつ誠実な初期対応',['○ 良い','','','','']],[34,'S-7','スタッフ間の連携・声掛け（ホール・キッチン連携）',['○ 良い','','','','']]]) },
      { name: '【C】Cleanliness（清潔さ）', items: items([[36,'C-1','客席テーブル・椅子・メニュー表の清掃と消毒',['○ 良い','','','','']],[37,'C-2','床面・壁面・ガラス・入口周辺の清掃状況',['○ 良い','','','','']],[38,'C-3','トイレ・洗面台の定期清掃と備品（ペーパー等）補充',['○ 良い','','','','']],[39,'C-4','厨房・作業台・シンク周りの衛生状態と整理整頓',['○ 良い','','','','']],[40,'C-5','調理器具・食器類の洗浄・殺菌・保管状態',['○ 良い','','','','']],[41,'C-6','ゴミ箱の回収頻度・分別とバックヤードの整理整頓',['○ 良い','','','','']],[42,'C-7','スタッフの手洗い・アルコール消毒・衛生ルールの徹底',['○ 良い','','','','']]]) }
    ],
    memos: [{row:45,label:'基本チェック',texts:['','','','','']},{row:46,label:'【Q】品質管理',texts:['','','','','']},{row:47,label:'【S】サービス',texts:['','','','','']},{row:48,label:'【C】清潔さ',texts:['','','','','']},{row:49,label:'全体総括・次回アクション',texts:['','','','','']}],
    checkerOptions: ['スタッフA','スタッフB','スタッフC','その他','ー（未選択）'],
    valueOptions: V
  };
  // ---- 5店舗・何もチェックしていない状態 ----
  var STORES = [
    { id: 'nandaimon', name: '南大門' },
    { id: 'hotateya', name: 'ホタテ屋' },
    { id: 'kakigen', name: '柿源' },
    { id: 'mirtillo-chitose', name: 'ミルティーロ千歳' },
    { id: 'mirtillo-shinmachi', name: 'ミルティーロ新町' }
  ];
  var MONTHS = ['2026年12月', '2027年1月', '2027年2月'];
  var db = {};
  function blank(store, month) {
    var s = JSON.parse(JSON.stringify(sheet));
    s.month = month; s.store = store.name;
    s.weeks.forEach(function (w) { w.checker = ''; });
    s.categories.forEach(function (c) { c.items.forEach(function (it) { it.values = ['', '', '', '', '']; }); });
    s.memos.forEach(function (m) { m.texts = ['', '', '', '', '']; });
    return s;
  }
  STORES.forEach(function (st) { db[st.id] = {}; MONTHS.forEach(function (m) { db[st.id][m] = blank(st, m); }); });
  function get(storeId, month) {
    if (!db[storeId]) throw new Error('店舗が見つかりません');
    return db[storeId][month];
  }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  var api = {
    getStores: function () { return STORES; },
    getInitData: function (storeId) { return { months: MONTHS, defaultMonth: '2026年12月', defaultWeek: 1, sheet: copy(get(storeId, '2026年12月')) }; },
    getMonthData: function (storeId, m) { return copy(get(storeId, m)); },
    getDashboard: function (storeId) { return { months: MONTHS.map(function (m) { return copy(get(storeId, m)); }) }; },
    saveWeek: function (p) {
      window.__lastSave = p;
      var sh = get(p.store, p.month), col = p.week - 1;
      sh.weeks[col].checker = p.checker;
      sh.categories.forEach(function (c) { c.items.forEach(function (it) { if (it.row in p.answers) it.values[col] = p.answers[it.row]; }); });
      sh.memos.forEach(function (m) { if (m.row in p.memos) m.texts[col] = p.memos[m.row]; });
      return copy(sh);
    }
  };
  function runner(ok, ng) {
    var r = { withSuccessHandler: function (f) { return runner(f, ng); }, withFailureHandler: function (f) { return runner(ok, f); } };
    Object.keys(api).forEach(function (k) {
      r[k] = function () { var a = arguments; setTimeout(function () { try { ok && ok(api[k].apply(null, a)); } catch (e) { ng && ng(e); } }, 300); };
    });
    return r;
  }
  window.google = { script: { run: runner() } };
})();
