import * as FileSystem from "expo-file-system";
import { decryptJson, encryptJson, getEncryptionKey } from "../security/appSecurity";
import { getDocumentFileUri } from "./atomicDocumentFileWrite";
import { BILL_PLATFORM_LABEL, BILL_TRADE_TYPE_LABEL, type BillEntry, validDay } from "../components/bill/model";

const filename = "bill_store.enc.json";

function validate(rows: BillEntry[]) {
  if (!Array.isArray(rows) || !rows.every(e =>
    e && typeof e.id === "string" && e.id && validDay(e.date) &&
    (e.type === "expense" || e.type === "income") && Number.isFinite(e.amount) && e.amount > 0 &&
    Object.prototype.hasOwnProperty.call(BILL_PLATFORM_LABEL,e.platform) &&
    Object.prototype.hasOwnProperty.call(BILL_TRADE_TYPE_LABEL,e.tradeType) &&
    typeof e.description === "string" && [e.time,e.transactionId,e.importKey].every(v => v == null || typeof v === "string")
  ) || new Set(rows.map(e => e.id)).size !== rows.length) {
    throw new Error("账单数据格式异常，已停止写入");
  }
}

// A failed read never becomes an empty writable ledger.
async function readBills(): Promise<BillEntry[]> {
  const uri = getDocumentFileUri(filename);
  if (!(await FileSystem.getInfoAsync(uri)).exists) return [];
  const rows = decryptJson<BillEntry[]>(await FileSystem.readAsStringAsync(uri), await getEncryptionKey());
  validate(rows);
  return rows;
}

export type Change = { add: BillEntry[] } | { update: BillEntry } | { remove: string };

let pending = Promise.resolve();
export async function queryBillEntries() {
  await pending;
  return readBills();
}

export function saveBillChange(change: Change) {
  const work = pending.then(async () => {
    const rows = await readBills();
    if ("add" in change) {
      rows.unshift(...change.add);
    } else {
      const id = "remove" in change ? change.remove : change.update.id;
      const index = rows.findIndex(e => e.id === id);
      if (index < 0) throw new Error("账单已不存在，请重新打开账单页");
      if ("remove" in change) rows.splice(index,1);
      else rows[index] = change.update;
    }
    validate(rows);
    const uri = getDocumentFileUri(filename);
    const tmp = uri + ".tmp";
    const content = encryptJson(rows, await getEncryptionKey());
    await FileSystem.writeAsStringAsync(tmp, content);
    // Never delete the existing ledger as a fallback if replacement fails.
    await FileSystem.moveAsync({ from: tmp, to: uri });
    return rows;
  });
  pending = work.then(() => undefined, () => undefined);
  return work;
}
