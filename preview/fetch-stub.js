// 通信テスト用: google.script.run を外し、fetch でダミーAPIに届くようにする
(function () {
  var run = window.google.script.run;
  delete window.google;
  window.QSC_API_URL_FORCE = 'https://script.google.com/macros/s/TEST/exec';
  window.__requests = [];
  window.fetch = function (url, opt) {
    window.__requests.push({ url: url, opt: opt });
    var req = JSON.parse(opt.body);
    return new Promise(function (resolve) {
      run.withSuccessHandler(function (r) { resolve(new Response(JSON.stringify({ ok: true, result: r }), { status: 200 })); })
         .withFailureHandler(function (e) { resolve(new Response(JSON.stringify({ ok: false, error: e.message }), { status: 200 })); })[req.fn].apply(null, req.args);
    });
  };
})();
