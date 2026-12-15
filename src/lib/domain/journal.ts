// 取引から複式簿記の仕訳行を作る。
// フェーズ1は税込経理（消費税を本体価格に含めて記帳）。税抜経理は後のフェーズで追加する。

import {
  type EntityType,
  type PaymentSource,
  paymentAccountCode,
  privatePortionAccountCode,
} from "./accounts";

export type TransactionInput = {
  kind: "expense" | "income";
  totalAmount: number;        // 税込・円
  accountCode: string;        // 経費なら経費科目、売上なら収益科目
  paymentSource: PaymentSource;
  businessRatio: number;      // 0〜100（経費のみ有効）
};

export type JournalLine = {
  side: "debit" | "credit";
  accountCode: string;
  amount: number;
};

export class JournalError extends Error {}

/** 事業分の金額。1円未満は切り捨て（事業分を多く見積もらない） */
export function businessPortion(total: number, ratio: number): number {
  return Math.floor((total * ratio) / 100);
}

export function buildJournalLines(txn: TransactionInput, entity: EntityType): JournalLine[] {
  if (!Number.isInteger(txn.totalAmount) || txn.totalAmount <= 0) {
    throw new JournalError("金額は1円以上の整数にしてください");
  }
  if (!Number.isInteger(txn.businessRatio) || txn.businessRatio < 0 || txn.businessRatio > 100) {
    throw new JournalError("事業割合は0〜100の整数にしてください");
  }

  const payAccount = paymentAccountCode(txn.paymentSource, entity, txn.kind);

  if (txn.kind === "income") {
    return [
      { side: "debit", accountCode: payAccount, amount: txn.totalAmount },
      { side: "credit", accountCode: txn.accountCode, amount: txn.totalAmount },
    ];
  }

  const business = businessPortion(txn.totalAmount, txn.businessRatio);
  const personal = txn.totalAmount - business;

  // 個人のお金で払った経費：事業分だけを「経費 / 事業主借（役員借入金）」で記帳する。
  // 私用分は事業と関係のないお金の動きなので帳簿に載せない。
  if (txn.paymentSource === "owner") {
    if (business === 0) {
      throw new JournalError("個人のお金で払った私用分だけの支出は、事業の帳簿には記帳しません");
    }
    return [
      { side: "debit", accountCode: txn.accountCode, amount: business },
      { side: "credit", accountCode: payAccount, amount: business },
    ];
  }

  const lines: JournalLine[] = [];
  if (business > 0) lines.push({ side: "debit", accountCode: txn.accountCode, amount: business });
  if (personal > 0) lines.push({ side: "debit", accountCode: privatePortionAccountCode(entity), amount: personal });
  lines.push({ side: "credit", accountCode: payAccount, amount: txn.totalAmount });
  return lines;
}

export function isBalanced(lines: JournalLine[]): boolean {
  const debit = lines.filter((l) => l.side === "debit").reduce((s, l) => s + l.amount, 0);
  const credit = lines.filter((l) => l.side === "credit").reduce((s, l) => s + l.amount, 0);
  return debit === credit && debit > 0;
}
