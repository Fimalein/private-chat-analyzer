# Android実機試用チェック（#51 / 合成データ限定）

> **2026-11-30 追記（現状）**
> - PR #47 は 2026-11-29 に main へマージ済みで、main が GitHub Pages（<https://fimalein.github.io/private-chat-analyzer/>）に公開されている。公開版には「試験版・架空データ専用」のバナーは出ない。
> - 下の「ビルド済み試用ZIP」は、マージ済みのブランチ `feat/strict-chatgpt-sharing-preflight` からのPRでだけ作られる設定のため、**今は新しく作られない**。「安全なローカル起動」の固定コミットも古い。実機確認は、公開中のPagesか、main をビルドしたもので行う。
> - 画面が変わっている：検索・プライバシー確認・ChatGPT用の書き出し・厳格版のボタンは、画面下のバー1本にまとまった（表示は「検索」「プライバシー」「ChatGPT用」「🧪」）。書き出し画面には「マスクしたい言葉」の欄が増えた。A01〜A11 の確認内容そのものは変わらない。
> - これは手順の更新であり、**実機試験の実施記録ではない**。

2026-11-29: PR #47はDraft。303件のテストとデスクトップ・モバイルエミュレーションの監査が成功したベースコミット `4c77c96b389eb4c3313cd6d5b42ff90b6609b8cb` に手順を追加する。**これは実機試験の実施記録ではない。** 私的な実会話は試験に使用しない。個人向け試用もまず架空データで行い、実会話の扱いはプライバシーレビュー後に判断する。

## ビルド済み試用ZIP（優先）

PR #47 の Privacy egress audit (synthetic Chromium) が成功した場合に限り、同じ監査済み静的ビルドと2種類の合成入力を `synthetic-local-pilot` という Actions artifact にまとめる。公開Pagesへのデプロイはしない。CIログで監査・依存関係ゲートを確認してから ZIP を取得する（GitHubログインが必要、保持7日）。アプリ上部に「試験版・架空データ専用」と表示されることを確認する。

PCにZIPを展開し、そのフォルダで以下を実行する。Node.js/npmは不要。Python 3 が必要。

```sh
python3 serve-synthetic-pilot.py
# Androidからアクセスする場合に限り、信頼できるLANのPC側IPv4アドレスを明示
python3 serve-synthetic-pilot.py --lan-ip 192.168.1.123
```

上のIPは例示。実際のPCのアドレスに置き換える。最初はPCの127.0.0.1:4173で動作を確認する。Androidでは表示されたLAN URLを開く。ファイルは `fixtures/` にあり、PCから端末へ転送する。BUILD_COMMIT.txt は実際の監査・ビルド対象のコミットを記録する。LAN HTTPではネイティブ共有が使えないことがある。公開デプロイやトンネルは不要。

## 安全なローカル起動（ZIPが未生成・期限切れの場合）

公開Pagesの現在のブランチ・ビルドは未確認。既存の pages-preview-setup.md と現行 pages.yml の自動デプロイ条件には差がある。PR版を使うために main を上書きしたり、公開デプロイを強行しない。

信頼できるPCとAndroidを同一の信頼できるLANにつなぐ。以下は別の作業ディレクトリに固定されたソースを取得する例。PCでだけ実行する。

```sh
git clone https://github.com/Fimalein/private-chat-analyzer.git private-chat-analyzer-pilot
cd private-chat-analyzer-pilot
git checkout --detach 221d05b8cc9ae6eea3ba8a6edf539b6791b8bca4
npm ci
npm run build
# PCのLAN IPv4アドレスに置換する（loopbackではAndroidから接続できない）
python3 -m http.server 4173 --bind <PC_LAN_IP> --directory out
```

Androidブラウザで http://<PC_LAN_IP>:4173 を開く。インターネットにポート公開しない。試験後はサーバー停止。HTTPのLAN試用ではセキュアコンテキストを要求するWeb Share API等が使えず、ZIP保存へのフォールバックになる可能性がある。ネイティブ共有を試験できない場合は未実施と記録し、別途信頼できるHTTPS環境で合成データを使う。

## 入力

- [30件の架空履歴](../../tests/fixtures/synthetic/SYNTHETIC_FIXTURE-android-30.txt)
- [偽の認証情報のブロック試験](../../tests/fixtures/synthetic/SYNTHETIC_FIXTURE-android-blocked.txt)

後者は実在する認証情報ではなく、ブロックを検証するテスト文字列。入力ファイルはPCからAndroidのDownloads等へ転送して読み込む。会話の発言を編集したり実履歴を混ぜない。

## 実機確認順序

| ID | 操作 | 期待結果 |
|---|---|---|
| A01 | 30件TXTをファイル選択で読み込み | 2話者・30件 |
| A02 | ChatGPTエクスポートの既定範囲 | 最新25件。FIRST_INCLUDED/LAST_MESSAGEあり、FIRST_EXCLUDED/BEFORE_LAST25なし |
| A03 | 最新100件、明示的な全件 | 30件・最初/最後の目印あり |
| A04 | 空の日付範囲、2026-10-11の両端指定 | 空は生成不可、正しい同一日指定は30件 |
| A05 | 全文ビューと4ファイル確認、受領先確認、最終承認 | すべて済むまで保存不可 |
| A06 | 通常比較版を選択して承認後ZIP保存 | 4ファイル。ZIP名末尾 original |
| A07 | 入替版を選択 | 承認と比較欄がリセット。再確認後ZIP名末尾 swapped。ID・順序・日時は不変、A/B本文参照・話者・集計反転 |
| A08 | 全件の2版を比較欄で検証 | 下の人工回答で一致表示、入替側の結論だけundeterminedにすると不一致警告 |
| A09 | 画面回転、戻る操作、キーボード、全画面レビュー、アプリ切替 | 内容の欠落や意図しない送信なし。中断時の状態を記録、変更時の承認リセットを確認 |
| A10 | 共有メニューを開いてキャンセル（送信しない） | 成功表示なし、または未対応ならZIPへのフォールバック。後者はネイティブ共有未検証 |
| A11 | 偽認証情報ファイルを別のダッシュボードに読み込み | 認証情報警告、通常/入替のプレビュー・保存不可 |

A08は全件スコープ・元のJSONLで発言m_000028がPERSON_Bであることを確認してから行う。以下はAIの実測結果ではなく、表示確認用の人工回答。

通常:
```json
{"caseId":"observer-review","requesterIdentity":"unknown","people":{"PERSON_A":{"concernLevel":0,"evidenceMessageIds":[]},"PERSON_B":{"concernLevel":1,"evidenceMessageIds":["m_000028"]}},"higherConcern":"PERSON_B"}
```
入替:
```json
{"caseId":"observer-review","requesterIdentity":"unknown","people":{"PERSON_A":{"concernLevel":1,"evidenceMessageIds":["m_000028"]},"PERSON_B":{"concernLevel":0,"evidenceMessageIds":[]}},"higherConcern":"PERSON_A"}
```

## 記録する結果

機種、Androidバージョン、ブラウザ名・バージョン、実際のコミット、HTTP/HTTPS、A01–A11のPASS/FAIL/未実施と不具合の概要のみ。実会話、実名、マッピング、端末識別情報は公開Issueに載せない。

## 残留リスク・判断

- 既存のChromium監査は試験された範囲の外部通信が0であったことのみ。Android実機や第三者のレビューではない。
- 各ファイル確認と再生成時の一致検査は承認されたバイト列を保つが、全文を本当に読んだことを証明しない。
- 比較器はIDの存在と構造・役割対応等を検査する。異なる範囲で同じIDが振り直された回答や、意味的に不適切な根拠を自動検出する保証はない。
- ZIP名から入替条件が分かるため、実モデル評価ではZIPを解凍して各版の4ファイルだけを個別に独立セッションに投入する。試験では外部送信不要。
- 自動マスキングは文脈での再識別を防ぐ保証がない。実会話への移行は別のリリース判断（#50 / #52）、一般公開は別途承認（#57）。
