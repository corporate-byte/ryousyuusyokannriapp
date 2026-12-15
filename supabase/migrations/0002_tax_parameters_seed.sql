-- 税率・控除額・特例の初期値
-- ※すべて needs_review = true（要確認）。配布前に国税庁の資料・条文または税理士に確認すること。
-- ※2026-12 時点で調べた内容。民間の解説記事を元にしたものは note に書いてある。

insert into public.tax_parameters (key, entity_type, value, valid_from, valid_to, note, source_url) values
-- 消費税率
('consumption_tax_rate_standard', null, '0.10', '2019-10-01', null, '標準税率 10%', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/'),
('consumption_tax_rate_reduced',  null, '0.08', '2019-10-01', null, '軽減税率 8%', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/'),

-- インボイス：免税事業者等からの仕入れの経過措置（課税仕入れを行った日で判定）
('invoice_transitional_ratio', null, '0.8', '2023-10-01', '2026-09-30', '経過措置 80%', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),
('invoice_transitional_ratio', null, '0.7', '2026-10-01', '2028-09-30', '令和8年度改正で 70% に（当初予定の 50% から変更）。解説記事ベース', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),
('invoice_transitional_ratio', null, '0.5', '2028-10-01', '2030-09-30', '令和8年度改正。解説記事ベース', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),
('invoice_transitional_ratio', null, '0.3', '2030-10-01', '2031-09-30', '令和8年度改正。解説記事ベース', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),
('invoice_transitional_ratio', null, '0',   '2031-10-01', null,         '経過措置終了。解説記事ベース', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),
('invoice_transitional_cap_per_supplier', null, '100000000', '2026-10-01', null,
 '一の相手方からの経過措置適用の上限 1億円（令和8年10月1日以後に開始する課税期間から。改正前は10億円）。解説記事ベース', null),

-- 小規模事業者の納税額の特例
('special_20_percent', null, '{"ratio": 0.2}', '2023-10-01', '2026-12-31',
 '2割特例：令和8年9月30日を含む課税期間まで。valid_to は個人（暦年）の場合。法人は決算期で異なる', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),
('special_30_percent', 'sole', '{"ratio": 0.3, "base_period_sales_limit": 10000000}', '2027-01-01', '2028-12-31',
 '3割特例：個人事業者のみ、令和9年分・令和10年分。基準期間の課税売上高1,000万円以下。解説記事ベース', 'https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/invoice-review/index.htm'),

-- 簡易課税のみなし仕入率
('simplified_deemed_purchase_ratio', null,
 '{"1": 0.9, "2": 0.8, "3": 0.7, "4": 0.6, "5": 0.5, "6": 0.4}', '2019-10-01', null, '第1種〜第6種事業', null),

-- 青色申告特別控除（個人）
('blue_return_deduction', 'sole', '{"etax_or_e_books": 650000, "double_entry_paper": 550000, "simple": 100000}', '2020-01-01', '2026-12-31',
 '令和8年分まで', null),
('blue_return_deduction', 'sole', '{"premium_e_books": 750000, "etax": 650000, "other": 100000}', '2027-01-01', null,
 '令和9年分から：75万（e-Tax＋優良な電子帳簿等）/65万（複式簿記＋期限内e-Tax）/10万。55万区分は廃止。75万の要件は解説で読み方が分かれている', 'https://www.freee.co.jp/personal-business/guide/articles/2947/'),

-- 減価償却
('small_consumable_asset_limit', null, '100000', '1998-04-01', null, '10万円未満は一括で経費（消耗品費など）', null),
('lump_sum_depreciation_limit',  null, '200000', '1998-04-01', null, '20万円未満は一括償却資産（3年均等）を選べる', null),
('sme_small_asset_special', null, '{"limit_exclusive": 300000, "annual_cap": 3000000}', '2006-04-01', '2026-03-31',
 '中小企業者等の少額減価償却資産の特例（30万円未満、年300万円まで）', null),
('sme_small_asset_special', null, '{"limit_exclusive": 400000, "annual_cap": 3000000}', '2026-04-01', '2029-03-31',
 '令和8年度改正で 40万円未満に引き上げ、令和11年3月31日まで延長（大綱段階の情報。条文で要確認）', 'https://www.mof.go.jp/tax_policy/tax_reform/outline/fy2026/08taikou_03.htm'),

-- 電子帳簿保存法（スキャナ保存）
('scanner_min_dpi', null, '200', '2024-01-01', null, 'スキャナ保存の解像度 200dpi 以上', 'https://www.nta.go.jp/law/joho-zeikaishaku/sonota/jirei/r0807scan/01.htm'),
('scanner_input_deadline', null, '{"standard_days": 70, "note": "おおむね7営業日以内（速やか）または最長約2か月と概ね7営業日以内（業務処理サイクル方式）"}',
 '2024-01-01', null, '入力期限。正確な日数は一問一答で要確認。アプリは70日を警告の目安にする', 'https://www.nta.go.jp/law/joho-zeikaishaku/sonota/jirei/r0807scan/01.htm'),

-- 帳簿の保存期間
('book_retention_years', 'sole', '7', '1900-01-01', null, '個人：帳簿7年（書類は5年のものもある）', null),
('book_retention_years', 'corp', '7', '1900-01-01', null, '法人：7年（欠損金がある年は10年）', null);
