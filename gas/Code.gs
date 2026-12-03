/**
 * QSCチェック スマホ入力ツール（Google Apps Script）
 *
 * 画面は GitHub Pages（docs/index.html）、このスクリプトはシートの読み書きだけを担当する。
 * どれか1つのスプレッドシート（例: 南大門QSCチェックシート）にバインドして使う。
 * そのスプレッドシートに「店舗一覧」シート（A列: 店舗名、B列: 各店舗のスプレッドシートURL）を作ると、
 * 1つのURLで複数店舗を切り替えられる。「店舗一覧」が無ければ、バインドしたシートだけを使う。
 *
 * 月ごとのシート（例: 2026年12月）をそのまま読み書きするので、
 * シート側の数式・サマリーはこれまで通り動く。
 *
 * 項目・確認者の選択肢はシートから毎回読み込むため、
 * シートで項目名を変えたり行を足したりすれば、アプリにも反映される。
 */

var MONTH_SHEET_PATTERN = /^\d{4}年\d{1,2}月$/;
var HEADER_LABEL = 'チェック項目';
var MEMO_HEADER_LABEL = '改善メモ・備考';
var ITEM_PATTERN = /^【([^】]+-\d+)】\s*(.*)$/;
var LABEL_COL = 2;       // B列
var FIRST_WEEK_COL = 3;  // C列 = 1週
var WEEK_COUNT = 5;
var TIMEZONE = 'Asia/Tokyo';
var STORE_LIST_SHEET = '店舗一覧';
var ITEM_MASTER_SHEET = 'チェック項目'; // 項目名と説明文（全店舗共通）

/**
 * 画面（GitHub Pages に置いた index.html）からのデータのやり取り。
 * Googleアカウントに複数ログインしているスマホでも動くように、
 * 画面は Apps Script では出さず、ここはデータの読み書きだけを受け持つ。
 *
 * 受け取る形: { fn: '関数名', args: [...] }  （Content-Type: text/plain で送られてくる）
 * 返す形:     { ok: true, result: ... } または { ok: false, error: 'メッセージ' }
 */
var API_FUNCTIONS = {
  getStores: function () { return getStores(); },
  getInitData: function (storeId) { return getInitData(storeId); },
  getMonthData: function (storeId, month) { return getMonthData(storeId, month); },
  getDashboard: function (storeId) { return getDashboard(storeId); },
  saveWeek: function (payload) { return saveWeek(payload); }
};

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    var fn = API_FUNCTIONS[req.fn];
    if (!fn) throw new Error('使えない操作です: ' + req.fn);
    out = { ok: true, result: fn.apply(null, req.args || []) };
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// URLをブラウザで開いたときの動作確認用
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'QSCチェックのデータ窓口は動いています' }))
    .setMimeType(ContentService.MimeType.JSON);
}

/** 選べる店舗の一覧: [{ id, name }] */
function getStores() {
  return listStores_().map(function (st) { return { id: st.id, name: st.name }; });
}

/** 初期表示用: 選べる月の一覧と、今日に合わせた月・週の初期値 */
function getInitData(storeId) {
  var ss = openStore_(storeId);
  var months = monthNames_(ss);

  var now = new Date();
  var thisMonth = Utilities.formatDate(now, TIMEZONE, 'yyyy年M月');
  var day = Number(Utilities.formatDate(now, TIMEZONE, 'd'));
  var defaultMonth = months.indexOf(thisMonth) >= 0 ? thisMonth : months[months.length - 1];
  var defaultWeek = Math.min(WEEK_COUNT, Math.ceil(day / 7));

  return {
    months: months,
    defaultMonth: defaultMonth,
    defaultWeek: months.indexOf(thisMonth) >= 0 ? defaultWeek : 1,
    sheet: defaultMonth ? readMonth_(ss.getSheetByName(defaultMonth)) : null
  };
}

/** 指定した月シートの内容を返す */
function getMonthData(storeId, monthName) {
  return readMonth_(getMonthSheet_(openStore_(storeId), monthName));
}

/** ダッシュボード用: すべての月シートの内容を古い順に返す */
function getDashboard(storeId) {
  var ss = openStore_(storeId);
  return {
    months: monthNames_(ss).map(function (n) { return readMonth_(ss.getSheetByName(n), true); })
  };
}

/**
 * 1週分の入力を保存する。
 * payload = {
 *   store: '<店舗ID>',
 *   month: '2026年12月', week: 1..5, checker: 'スタッフA',
 *   answers: { '<行番号>': '○ 良い' | '△ まあまあ' | '× 悪い' | '' },
 *   memos:   { '<行番号>': 'テキスト' }   // その週の欄に書く
 * }
 */
function saveWeek(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = getMonthSheet_(openStore_(payload.store), payload.month);
    var layout = readMonth_(sheet);
    var week = Number(payload.week);
    if (!(week >= 1 && week <= WEEK_COUNT)) throw new Error('週の指定が正しくありません: ' + payload.week);
    var col = FIRST_WEEK_COL + week - 1;

    // 確認者
    if (payload.checker !== undefined) {
      if (payload.checker && layout.checkerOptions.length && layout.checkerOptions.indexOf(payload.checker) < 0) {
        throw new Error('確認者がリストにありません: ' + payload.checker);
      }
      sheet.getRange(layout.checkerRow, col).setValue(payload.checker || '');
    }

    // 各項目（行が実際に項目行かを確認してから書く）
    var itemRows = {};
    layout.categories.forEach(function (c) {
      c.items.forEach(function (it) { itemRows[it.row] = true; });
    });
    var answers = payload.answers || {};
    Object.keys(answers).forEach(function (key) {
      var row = Number(key);
      if (!itemRows[row]) throw new Error('項目の行が見つかりません: ' + key);
      var v = answers[key] || '';
      if (v && layout.valueOptions.indexOf(v) < 0) throw new Error('選択肢にない値です: ' + v);
      sheet.getRange(row, col).setValue(v);
    });

    // メモ（週ごとの欄。入力画面で編集した全文で上書き）
    var memoRows = {};
    layout.memos.forEach(function (m) { memoRows[m.row] = true; });
    var memos = payload.memos || {};
    Object.keys(memos).forEach(function (key) {
      var row = Number(key);
      if (!memoRows[row]) throw new Error('メモ欄の行が見つかりません: ' + key);
      sheet.getRange(row, col).setValue(memos[key] || '');
    });

    SpreadsheetApp.flush();
    return readMonth_(sheet);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------

/**
 * 店舗の一覧。「店舗一覧」シートがあればそこから、無ければバインドしたスプレッドシートだけ。
 * id はスプレッドシートのID。
 */
function listStores_() {
  var home = SpreadsheetApp.getActiveSpreadsheet();
  var listSheet = home.getSheetByName(STORE_LIST_SHEET);
  var stores = [];
  if (listSheet && listSheet.getLastRow() >= 2) {
    listSheet.getRange(2, 1, listSheet.getLastRow() - 1, 2).getDisplayValues().forEach(function (r) {
      var name = String(r[0] || '').trim();
      var id = spreadsheetIdOf_(r[1]);
      if (name && id) stores.push({ id: id, name: name });
    });
  }
  if (!stores.length) {
    stores.push({ id: home.getId(), name: storeNameOf_(home) });
  }
  return stores;
}

function openStore_(storeId) {
  var stores = listStores_();
  var st = stores.filter(function (x) { return x.id === storeId; })[0];
  if (!st) {
    if (stores.length === 1 && !storeId) st = stores[0];
    else throw new Error('店舗が見つかりません。店舗一覧を確認してください。');
  }
  var home = SpreadsheetApp.getActiveSpreadsheet();
  return st.id === home.getId() ? home : SpreadsheetApp.openById(st.id);
}

// URLでもIDだけでも受け付ける
function spreadsheetIdOf_(v) {
  v = String(v || '').trim();
  var m = v.match(/\/d\/([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{20,}$/.test(v) ? v : '';
}

// 月シートの「店舗名」欄から店舗名を取る（無ければファイル名）
function storeNameOf_(ss) {
  // 新しい月から順に見て、店舗名欄に書いてある名前を使う（「（店舗名を入力）」のような未記入は飛ばす）
  var names = monthNames_(ss);
  for (var i = names.length - 1; i >= 0; i--) {
    var name = readMonth_(ss.getSheetByName(names[i])).store;
    if (name && !/^[（(]/.test(name)) return name;
  }
  return ss.getName();
}

function monthNames_(ss) {
  return ss.getSheets()
    .map(function (s) { return s.getName(); })
    .filter(function (n) { return MONTH_SHEET_PATTERN.test(n); })
    .sort(compareMonthNames_);
}

function getMonthSheet_(ss, monthName) {
  if (!MONTH_SHEET_PATTERN.test(monthName || '')) throw new Error('月の指定が正しくありません: ' + monthName);
  var sheet = ss.getSheetByName(monthName);
  if (!sheet) throw new Error('シートが見つかりません: ' + monthName);
  return sheet;
}

// light = true のときは、プルダウンの選択肢を読まない（ダッシュボード用に速くする）
function readMonth_(sheet, light) {
  var lastRow = sheet.getLastRow();
  var width = FIRST_WEEK_COL + WEEK_COUNT; // B〜H列あたりまで
  var values = sheet.getRange(1, 1, lastRow, width).getDisplayValues();
  var label = function (r) { return String(values[r - 1][LABEL_COL - 1] || '').trim(); };
  var cell = function (r, c) { return String(values[r - 1][c - 1] || '').trim(); };

  // 基本情報（B列の見出しで探す）
  var info = {};
  for (var r = 1; r <= lastRow; r++) {
    var l = label(r);
    if (l === '店舗名') info.store = cell(r, 3);
    if (l === '責任者') info.manager = cell(r, 3);
    if (l === '目標達成率') info.target = cell(r, 3);
    if (l === HEADER_LABEL) { info.headerRow = r; break; }
  }
  if (!info.headerRow) throw new Error('「' + HEADER_LABEL + '」の見出し行が見つかりません: ' + sheet.getName());

  var checkerRow = info.headerRow + 1;
  var weeks = [];
  for (var w = 0; w < WEEK_COUNT; w++) {
    var checker = cell(checkerRow, FIRST_WEEK_COL + w);
    weeks.push({ label: cell(info.headerRow, FIRST_WEEK_COL + w) || (w + 1) + '週', checker: checker });
  }

  // 項目とカテゴリ
  var categories = [];
  var current = null;
  var memoHeaderRow = null;
  for (r = checkerRow + 1; r <= lastRow; r++) {
    l = label(r);
    if (l === MEMO_HEADER_LABEL) { memoHeaderRow = r; break; }
    if (!l) continue;
    var m = l.match(ITEM_PATTERN);
    if (m) {
      if (!current) { current = { name: 'その他', items: [] }; categories.push(current); }
      var vals = [];
      for (w = 0; w < WEEK_COUNT; w++) vals.push(cell(r, FIRST_WEEK_COL + w));
      var master = itemMaster_()[m[1]] || {};
      current.items.push({ row: r, code: m[1], title: master.title || m[2], desc: master.desc || '', values: vals });
    } else {
      current = { name: l, items: [] };
      categories.push(current);
    }
  }
  categories = categories.filter(function (c) { return c.items.length > 0; });

  // メモ欄
  var memos = [];
  if (memoHeaderRow) {
    for (r = memoHeaderRow + 1; r <= lastRow; r++) {
      l = label(r);
      if (!l) break;
      var texts = [];
      for (w = 0; w < WEEK_COUNT; w++) texts.push(String(values[r - 1][FIRST_WEEK_COL - 1 + w] || ''));
      memos.push({ row: r, label: l, texts: texts });
    }
  }

  // 選択肢（プルダウンの設定から取得）
  var checkerOptions = light ? [] : listOptions_(sheet.getRange(checkerRow, FIRST_WEEK_COL));
  var firstItemRow = categories.length ? categories[0].items[0].row : null;
  var valueOptions = (!light && firstItemRow) ? listOptions_(sheet.getRange(firstItemRow, FIRST_WEEK_COL)) : [];
  if (!valueOptions.length) valueOptions = ['○ 良い', '△ まあまあ', '× 悪い', 'ー（未選択）'];

  return {
    month: sheet.getName(),
    store: info.store || '',
    manager: info.manager || '',
    target: info.target || '',
    checkerRow: checkerRow,
    weeks: weeks,
    categories: categories,
    memos: memos,
    checkerOptions: checkerOptions,
    valueOptions: valueOptions
  };
}

function listOptions_(range) {
  var rule = range.getDataValidation();
  if (!rule) return [];
  if (rule.getCriteriaType() !== SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return [];
  return (rule.getCriteriaValues()[0] || []).map(String);
}

function compareMonthNames_(a, b) {
  var pa = a.match(/(\d+)年(\d+)月/), pb = b.match(/(\d+)年(\d+)月/);
  return (Number(pa[1]) * 12 + Number(pa[2])) - (Number(pb[1]) * 12 + Number(pb[2]));
}

/**
 * 最初に一度だけ、Apps Script の画面でこの関数を選んで ▶実行 する。
 * シートを読み書きする許可を出すため。実行ログに店舗一覧が出ればOK。
 */
function 最初に一度だけ実行() {
  Logger.log(JSON.stringify(getStores()));
}

/**
 * 「チェック項目」シート（このスプレッドシート）から、項目名と説明文を読む。
 * A: 項目コード（例 Q-1） / B: 項目名 / C: チェックのポイント
 * ここを書き換えれば、アプリの表示がすぐ変わる（全店舗共通）。
 */
var itemMasterCache_ = null;
function itemMaster_() {
  if (itemMasterCache_) return itemMasterCache_;
  var map = {};
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ITEM_MASTER_SHEET);
  if (sheet && sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getDisplayValues().forEach(function (row) {
      var code = String(row[0]).replace(/[【】\s]/g, '');
      if (code) map[code] = { title: String(row[1]).trim(), desc: String(row[2]).trim() };
    });
  }
  itemMasterCache_ = map;
  return map;
}

/**
 * 「チェック項目」シートの項目名を、全店舗の月シート（B列）にも書き込む。
 * アプリには自動で反映されるので、シート側の表記もそろえたいときだけ実行する。
 */
function 項目名を全店舗のシートに反映() {
  var master = itemMaster_();
  var log = [];
  listStores_().forEach(function (st) {
    try {
      var ss = openStore_(st.id);
      var count = 0;
      monthNames_(ss).forEach(function (name) {
        var sheet = ss.getSheetByName(name);
        var range = sheet.getRange(1, LABEL_COL, sheet.getLastRow(), 1);
        var labels = range.getValues();
        labels.forEach(function (row, i) {
          var m = String(row[0]).trim().match(ITEM_PATTERN);
          if (!m || !master[m[1]] || !master[m[1]].title) return;
          var label = '【' + m[1] + '】' + master[m[1]].title;
          if (label !== String(row[0]).trim()) { sheet.getRange(i + 1, LABEL_COL).setValue(label); count++; }
        });
      });
      log.push(st.name + ': ' + count + 'か所');
    } catch (e) {
      log.push(st.name + ': 書き込めませんでした（' + e.message + '）');
    }
  });
  Logger.log(log.join('\n'));
  try { SpreadsheetApp.getUi().alert('項目名を反映しました\n\n' + log.join('\n')); } catch (e) {}
}

// スプレッドシートを開いたときに「QSCチェック」メニューを出す
function onOpen() {
  SpreadsheetApp.getUi().createMenu('QSCチェック')
    .addItem('項目名を全店舗のシートに反映', '項目名を全店舗のシートに反映')
    .addItem('集計式を直す', '集計式を直す')
    .addToUi();
}
