# 領収書管理＆確定申告サポート

個人事業主（と法人）向け。スマホで領収書を撮ると、AIが読み取り、複式簿記の仕訳まで作ってGoogleスプレッドシートに書き出す。

- 画像は **利用者本人のGoogleドライブ** に原本の解像度で保存（運営者は見られない。`drive.file` 権限＝アプリが作ったファイルだけ扱う）
- 帳簿データは Supabase（RLSで本人だけ）。アプリが正、スプシは毎回作り直す一方向
- AIの結果は提案。最終判断は利用者。**不安な時は税理士へ**

## 現在の範囲（フェーズ1）

| 機能 | 状態 |
|---|---|
| Googleログイン・初期設定（個人／法人、科目の自動作成、ドライブのフォルダとスプシの作成） | ✅ |
| 撮影 → ドライブ保存（SHA-256 照合）→ AI読み取り → 確認 → 保存（3タップ） | ✅ |
| 複数枚まとめて読み込み・PDF | ✅ |
| 自信の低い項目を黄色表示・重複警告・支払先ごとの科目学習 | ✅ |
| 仕訳の自動作成（家事按分・支払方法ごとの貸方・法人は役員貸付金/借入金） | ✅ テストあり |
| スプシ反映（経費一覧・月次集計・科目別集計・仕訳帳、画像リンク付き） | ✅ |
| 一覧・検索（日付・金額・取引先）・訂正削除の履歴・論理削除のみ | ✅ |
| 期首残高（途中から移る人向け）・所得控除の入力 | ✅ 入力のみ |
| 動画モード・ダッシュボード | フェーズ2 |
| 総勘定元帳・決算書・減価償却 | フェーズ3 |
| 青色申告決算書・会計ソフト用CSV・年末チェック・相談チャット・インボイス番号の国税庁照合 | フェーズ4 |

税率・特例などの値は `tax_parameters` 表にある（コードに直書きしない）。初期値はすべて **要確認**（`needs_review = true`）。

## 構成

- `src/lib/domain/` 仕訳・集計・入力チェック・スプシの表（純粋な関数、`npm test`）
- `src/lib/google/` トークン（AES-256-GCMで暗号化保存）、Drive/Sheets API
- `src/app/api/` 原本登録、取引保存、スプシ反映
- `supabase/migrations/` 表・トリガー（削除禁止、履歴、原本の改ざん防止）・RLS
- `supabase/functions/scan-receipt/` Claude（既定 `claude-haiku-5-5`）で読み取る Edge Function

## セットアップ

1. Supabase：`supabase/migrations/*.sql` を順に適用
2. Google Cloud Console
   - Google Drive API と Google Sheets API を有効化
   - OAuth 同意画面：スコープに `.../auth/drive.file` を追加
   - OAuth クライアントID（ウェブ）：承認済みリダイレクトURIに `https://<project>.supabase.co/auth/v1/callback`
3. Supabase ダッシュボード > Authentication > Providers > Google：上のクライアントIDとシークレットを設定。Redirect URLs にアプリのURL `/auth/callback` を追加
4. Edge Function のシークレット：`ANTHROPIC_API_KEY`、`APP_ORIGINS`（アプリのURL、カンマ区切り）
5. `cp .env.example .env.local` して値を入れる
6. `npm install && npm run dev`

```bash
npm test          # 仕訳・集計のテスト
npm run typecheck
npm run build
```
