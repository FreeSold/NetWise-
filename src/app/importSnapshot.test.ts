import { describe, expect, it } from "vitest";
import type { ParsedAsset, ParseResult } from "../domain/types";
import { buildImportSnapshotPayload, type EditableAssetItem, type ImportedImageMeta } from "./importSnapshot";

function parsedAsset(name: string, amount: number, assetClass: ParsedAsset["assetClass"], source: ParsedAsset["source"]): ParsedAsset {
  return { name, amount, assetClass, source, currency: "CNY", confidence: 1, recognizedLabel: name };
}

function imageMeta(uri: string, hash: string, screenType: ParseResult["screenType"], rawOcrText: string): ImportedImageMeta {
  return {
    uri,
    hash,
    engine: "mlkit",
    rawOcrText,
    parseResult: { screenType, assets: [], warnings: [] }
  };
}

function editable(row: {
  name: string;
  amount: string;
  assetClass: ParsedAsset["assetClass"];
  source: ParsedAsset["source"];
  imageUri: string;
}): EditableAssetItem {
  return {
    ...parsedAsset(row.name, Number(row.amount), row.assetClass, row.source),
    imageUri: row.imageUri,
    localId: row.name,
    amountInput: row.amount,
    amountError: null
  };
}

describe("buildImportSnapshotPayload", () => {
  it("preserves edited asset classes and groups assets by the image's recognized platform", () => {
    const alipayUri = "file:///alipay.png";
    const cmbUri = "file:///cmb.png";
    const payload = buildImportSnapshotPayload(
      [
        editable({ name: "余额宝", amount: "1234.56", assetClass: "cash", source: "alipay_wealth", imageUri: alipayUri }),
        editable({ name: "基金持仓", amount: "800.00", assetClass: "fund", source: "alipay_wealth", imageUri: alipayUri }),
        editable({ name: "股票", amount: "2500.00", assetClass: "stock", source: "cmb_property", imageUri: cmbUri })
      ],
      [imageMeta(alipayUri, "hash-a", "alipay_wealth", "支付宝余额宝"), imageMeta(cmbUri, "hash-c", "cmb_property", "招商股票")],
      ["hash-c", "hash-a"]
    );

    expect(payload.validationErrors).toEqual([]);
    expect(payload.assetBuckets).toEqual([
      {
        bucketId: "alipay_wealth",
        assets: [
          expect.objectContaining({ name: "余额宝", amount: 1234.56, assetClass: "cash", source: "alipay_wealth" }),
          expect.objectContaining({ name: "基金持仓", amount: 800, assetClass: "fund", source: "alipay_wealth" })
        ]
      },
      {
        bucketId: "cmb_property",
        assets: [expect.objectContaining({ name: "股票", amount: 2500, assetClass: "stock", source: "cmb_property" })]
      }
    ]);
    expect(payload.ocrTextsForSave).toEqual(["招商股票", "支付宝余额宝"]);
  });
});
