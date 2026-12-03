#!/bin/sh
# docs/index.html の先頭にダミーデータを差し込んだプレビュー用ページを作る
cd "$(dirname "$0")"
cp ../docs/config.js config.js
sed 's#<head>#<head><script src="mock.js"></script>#' ../docs/index.html > index.html
# 通信テスト用: fetch でダミーのAPIに届くか確かめるページ
sed 's#<head>#<head><script src="mock.js"></script><script src="fetch-stub.js"></script>#' ../docs/index.html > fetch-test.html
