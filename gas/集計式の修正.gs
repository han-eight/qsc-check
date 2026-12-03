/**
 * 集計式の修正（シートのオーナーが一度だけ実行する）
 *
 * 今の集計式は、まだ入力していない週や月を「0%」として数えるため、
 * 週別表や期間平均が実際より低く出る。
 * 未入力のところは空欄にして、平均から外すように式を書き換える。
 *
 * 実行方法: Apps Script の画面で、上の関数リストから「集計式を直す」を選んで ▶実行。
 * 「店舗一覧」に載っている全店舗をまとめて直す。
 * 月シートや店舗を新しく作ったときも、もう一度実行すればそのシートも直る（何回実行しても同じ結果）。
 */
function 集計式を直す() {
  var log = [];

  // 「店舗一覧」に載っている全店舗（無ければこのスプレッドシートだけ）
  listStores_().forEach(function (st) {
    try {
      var ss = openStore_(st.id);
      ss.getSheets().forEach(function (sheet) {
        var name = sheet.getName();
        if (MONTH_SHEET_PATTERN.test(name)) {
          log.push(st.name + ' ' + name + ': ' + fixMonthSheet_(sheet) + 'セル');
        }
      });
      var summary = ss.getSheetByName('QSCサマリー');
      if (summary) log.push(st.name + ' QSCサマリー: ' + fixSummarySheet_(summary) + 'セル');
    } catch (e) {
      log.push(st.name + ': 直せませんでした（' + e.message + '）');
    }
  });

  SpreadsheetApp.flush();
  Logger.log(log.join('\n'));
  try { SpreadsheetApp.getUi().alert('集計式を直しました\n\n' + log.join('\n')); } catch (e) {}
}

// 数式の「,0)」で終わる IFERROR を「,"")」に変え、空欄なら判定も空欄にする
function fixMonthSheet_(sheet) {
  var range = sheet.getRange(1, 1, sheet.getLastRow(), 8); // A〜H列
  var formulas = range.getFormulas();
  var count = 0;
  for (var r = 0; r < formulas.length; r++) {
    for (var c = 0; c < formulas[r].length; c++) {
      var f = formulas[r][c];
      if (!f) continue;
      var nf = f;
      // 達成率・総合: 未入力なら空欄
      nf = nf.replace(/^=IFERROR\((.*),0\)$/, '=IFERROR($1,"")');
      // 週別表の総合平均: 全部空欄なら空欄
      nf = nf.replace(/^=AVERAGE\(([A-Z]+\d+:[A-Z]+\d+)\)$/, '=IFERROR(AVERAGE($1),"")');
      // 判定: 総合が空欄なら空欄
      var m = nf.match(/^=IF\(([A-Z]+\d+)>=([A-Z]+\d+),"目標達成","要改善"\)$/);
      if (m) nf = '=IF(' + m[1] + '="","",IF(' + m[1] + '>=' + m[2] + ',"目標達成","要改善"))';
      if (nf !== f) {
        sheet.getRange(r + 1, c + 1).setFormula(nf);
        count++;
      }
    }
  }
  return count;
}

function fixSummarySheet_(sheet) {
  var range = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn());
  var formulas = range.getFormulas();
  var count = 0;
  for (var r = 0; r < formulas.length; r++) {
    for (var c = 0; c < formulas[r].length; c++) {
      var f = formulas[r][c];
      if (!f) continue;
      var nf = f.replace(/^=IFERROR\((.*),0\)$/, '=IFERROR($1,"")');
      // 判定: 例 =IF(C11>='2026年12月'!C5,"目標達成","要改善") / =IF(C14>=0.9,…)
      var m = nf.match(/^=IF\(([A-Z]+\d+)>=(.+?),"目標達成","要改善"\)$/);
      if (m) nf = '=IF(' + m[1] + '="","",IF(' + m[1] + '>=' + m[2] + ',"目標達成","要改善"))';
      if (nf !== f) {
        sheet.getRange(r + 1, c + 1).setFormula(nf);
        count++;
      }
    }
  }
  return count;
}
