import * as FileSystem from "expo-file-system";
import type { AssetClass, ParseResult, ParsedAsset, ScreenType } from "../domain/types";
import { decryptJson, encryptJson, getEncryptionKey } from "../security/appSecurity";
import { filterNewImageHashesForImportDate } from "./importImageHashDedup";

export type TrendFilter = "all" | AssetClass;

export type TrendPoint = {
  date: string;
  total: number;
};

/** 折线「全部」模式下按资产类的分项序列 */
export type TrendSeriesBreakdown = {
  assetClass: AssetClass;
  points: TrendPoint[];
};

const ASSET_CLASSES_FOR_BREAKDOWN: AssetClass[] = [
  "cash",
  "fund",
  "insurance",
  "stock",
  "wealth_management"
];

export type PlatformTrendFilter = "cmb" | "alipay" | "wechat";

type SaveResult = {
  saved: boolean;
  date: string;
};

export type DailySummary = {
  date: string;
  total: number;
  byClass: Record<AssetClass, number>;
};

/** 单次导入内按「内置页面类型 screenType」或「自定义识别模块 id」分组的资产列表 */
export type SnapshotAssetBucket = {
  bucketId: string;
  assets: ParsedAsset[];
};

export type SnapshotRecord = {
  id: number;
  importDate: string;
  imageHashes: string[];
  /** 各桶资产展开后的扁平列表，与 assetBuckets 一致；旧数据仅此项 */
  assets: ParsedAsset[];
  /** 新快照：与 assets 同步，按页面类型 / 模块 id 分桶 */
  assetBuckets?: SnapshotAssetBucket[];
  /** 与 imageHashes 同序的 OCR 全文，用于自定义识别模块匹配；旧数据无此字段 */
  ocrTexts?: string[];
  /** 测试数据折线快照，可通过 clearSeedTestData / clearAllImportHistory 清除 */
  seedTest?: boolean;
};

type StorePayload = {
  snapshots: SnapshotRecord[];
};

const STORE_FILE_NAME = "netwise-asset-history.json";
/** 与主库同目录的临时文件，写入完成后再 move 到主文件名，降低写入中断导致主文件半写入的风险 */
const STORE_TEMP_FILE_NAME = `${STORE_FILE_NAME}.tmp`;

/** 解密失败时抛出，携带备份路径（若有）；禁止与「空快照」静默混淆 */
export class AssetStoreDecryptError extends Error {
  readonly code = "ASSET_STORE_DECRYPT_FAILED" as const;
  /** 本会话内首次备份成功时的目标路径；未备份或跳过时为 null */
  readonly backupUri: string | null;

  constructor(message: string, backupUri: string | null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AssetStoreDecryptError";
    this.backupUri = backupUri;
  }
}

/** 本会话内已对损坏主库文件尝试过备份，避免每次 readStore 都复制一份 */
let corruptMainStoreBackupAttempted = false;

function getTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getStoreFileUri(): string {
  if (!FileSystem.documentDirectory) {
    throw new Error("文件存储目录不可用");
  }
  return `${FileSystem.documentDirectory}${STORE_FILE_NAME}`;
}

function getStoreTempFileUri(): string {
  if (!FileSystem.documentDirectory) {
    throw new Error("文件存储目录不可用");
  }
  return `${FileSystem.documentDirectory}${STORE_TEMP_FILE_NAME}`;
}

export async function initAssetHistoryDb(): Promise<void> {
  const fileUri = getStoreFileUri();
  const fileInfo = await FileSystem.getInfoAsync(fileUri);
  if (fileInfo.exists) {
    return;
  }
  await writeStore({ snapshots: [] });
}

function compactOcrSnippet(text: string): string {
  return text.replace(/\s+/g, "");
}

function buildSnapshotOcrCompact(ocrTexts: string[] | undefined): string {
  if (!ocrTexts?.length) {
    return "";
  }
  return ocrTexts.map((t) => compactOcrSnippet(t)).join("");
}

/** 合并 OCR 去空白后，任一关键词以子串形式出现即视为命中该模块 */
function keywordsAnyMatchInCompactOcr(compactOcr: string, compactKeywords: string[]): boolean {
  if (!compactOcr || !compactKeywords.length) {
    return false;
  }
  return compactKeywords.some((k) => k.length > 0 && compactOcr.includes(k));
}

/**
 * 写入一次导入快照。`assetBuckets` 为按页面类型或自定义模块 id 分组的资产；持久化时同时写入扁平 `assets`（与各桶展开一致）。
 */
export async function saveImportSnapshot(
  imageHashes: string[],
  assetBuckets: SnapshotAssetBucket[],
  ocrTexts?: string[]
): Promise<SaveResult> {
  const date = getTodayDate();
  const uniqueHashes = [...new Set(imageHashes)].filter(Boolean);
  if (!uniqueHashes.length) {
    return { saved: false, date };
  }

  const assets = assetBuckets.flatMap((b) => b.assets);
  const store = await readStore();
  const newHashes = filterNewImageHashesForImportDate(date, uniqueHashes, store.snapshots);
  if (!newHashes.length) {
    return { saved: false, date };
  }

  let ocrForNew: string[] | undefined;
  if (ocrTexts && ocrTexts.length && newHashes.length) {
    const ocrByHash = new Map(uniqueHashes.map((h, i) => [h, ocrTexts[i] ?? ""]));
    ocrForNew = newHashes.map((h) => ocrByHash.get(h) ?? "");
  }

  const nextId = store.snapshots.length ? Math.max(...store.snapshots.map((item) => item.id)) + 1 : 1;
  store.snapshots.push({
    id: nextId,
    importDate: date,
    imageHashes: newHashes,
    assets,
    assetBuckets: assetBuckets.map((b) => ({ bucketId: b.bucketId, assets: [...b.assets] })),
    ...(ocrForNew ? { ocrTexts: ocrForNew } : {})
  });
  await writeStore(store);

  return { saved: true, date };
}

/** 由单次 OCR 解析结果得到该图对应快照分桶 id（内置为 screenType；未识别且命中自定义模块时为模块 id） */
export function resolveSnapshotBucketIdFromParseResult(pr: ParseResult): string {
  if (pr.screenType !== "unknown") {
    return pr.screenType;
  }
  const first = pr.customModuleIds?.[0];
  if (first) {
    return first;
  }
  return "unknown";
}

type MainTrendIncrementalLatestState = {
  latestPlatformByBucket: Record<PlatformTrendFilter, Map<string, SnapshotRecord>>;
  latestCustomById: Map<string, SnapshotRecord | null>;
};

type CustomModuleKeywordMeta = { id: string; compactKws: string[] };

function emptyMainTrendIncrementalState(customModuleIds: string[]): MainTrendIncrementalLatestState {
  return {
    latestPlatformByBucket: { alipay: new Map(), cmb: new Map(), wechat: new Map() },
    latestCustomById: new Map(customModuleIds.map((id) => [id, null]))
  };
}

function applySnapshotToMainTrendIncrementalState(
  state: MainTrendIncrementalLatestState,
  s: SnapshotRecord,
  modMeta: CustomModuleKeywordMeta[]
): void {
  const platforms: PlatformTrendFilter[] = ["alipay", "cmb", "wechat"];
  for (const p of platforms) {
    for (const bucketId of platformBuiltinBucketIds(p)) {
      if (!collectPlatformBucketAssetsFromSnapshot(s, p, bucketId).length) {
        continue;
      }
      const current = state.latestPlatformByBucket[p].get(bucketId) ?? null;
      state.latestPlatformByBucket[p].set(bucketId, pickNewerSnapshotCandidate(current, s));
    }
  }
  for (const mod of modMeta) {
    if (!snapshotQualifiesAsCustomModuleLatestCandidate(s, mod.id, mod.compactKws)) {
      continue;
    }
    const cur = state.latestCustomById.get(mod.id) ?? null;
    state.latestCustomById.set(mod.id, pickNewerSnapshotCandidate(cur, s));
  }
}

function byClassFromMainTrendIncrementalState(
  state: MainTrendIncrementalLatestState,
  customModules: { id: string; keywords: string[] }[]
): Record<AssetClass, number> {
  const byClass = emptyByClassTotals();
  const platforms: PlatformTrendFilter[] = ["alipay", "cmb", "wechat"];
  for (const p of platforms) {
    for (const [bucketId, snap] of state.latestPlatformByBucket[p]) {
      mergeByClassTotals(byClass, sumAssetsByClass(collectPlatformBucketAssetsFromSnapshot(snap, p, bucketId)));
    }
  }
  for (const mod of customModules) {
    const snap = state.latestCustomById.get(mod.id) ?? null;
    if (!snap) {
      continue;
    }
    mergeByClassTotals(byClass, sumAssetsForCustomModuleContribution(snap, mod));
  }
  return byClass;
}

/**
 * 主趋势：在每个「有资产数据的导入日」上，平台按各内置页面类型分别取截至该日的最近快照，自定义模块按模块取最近快照；口径与 `combinedSummaryFromSnapshotList` 相同。
 * 单次扫描 O(N + D)，避免对每个图表日再全量过滤快照。
 */
function computeMainTrendCumulativeByClassSeries(
  snapshots: SnapshotRecord[],
  customModules: { id: string; keywords: string[] }[]
): { uniqueDates: string[]; byClassAtDate: Record<AssetClass, number>[] } {
  const withAssets = snapshots.filter((s) => s.assets.length);
  const uniqueDates = [...new Set(withAssets.map((s) => s.importDate))].sort((a, b) => a.localeCompare(b));
  if (!uniqueDates.length) {
    return { uniqueDates: [], byClassAtDate: [] };
  }
  const sorted = [...withAssets].sort((a, b) => {
    const cmp = a.importDate.localeCompare(b.importDate);
    if (cmp !== 0) {
      return cmp;
    }
    return a.id - b.id;
  });
  const modMeta: CustomModuleKeywordMeta[] = customModules.map((m) => ({
    id: m.id,
    compactKws: m.keywords.map((k) => compactOcrSnippet(k.trim())).filter(Boolean)
  }));
  const state = emptyMainTrendIncrementalState(customModules.map((m) => m.id));
  const byClassAtDate: Record<AssetClass, number>[] = [];
  let si = 0;
  for (const date of uniqueDates) {
    while (si < sorted.length && sorted[si].importDate <= date) {
      applySnapshotToMainTrendIncrementalState(state, sorted[si], modMeta);
      si += 1;
    }
    byClassAtDate.push(byClassFromMainTrendIncrementalState(state, customModules));
  }
  return { uniqueDates, byClassAtDate };
}

function buildMainTrendSeriesFromSnapshots(
  snapshots: SnapshotRecord[],
  filter: TrendFilter,
  customModules: { id: string; keywords: string[] }[]
): TrendPoint[] {
  const { uniqueDates, byClassAtDate } = computeMainTrendCumulativeByClassSeries(snapshots, customModules);
  return uniqueDates.map((date, i) => {
    const byClass = byClassAtDate[i];
    const total =
      filter === "all"
        ? roundMoney(Object.values(byClass).reduce((sum, value) => sum + value, 0))
        : roundMoney(byClass[filter]);
    return { date, total };
  });
}

/** 主趋势「全部」时：与各时点日期对齐的各资产类分项（用于多折线），与主序列同源 */
function buildMainTrendBreakdownSeriesFromCumulative(
  uniqueDates: string[],
  byClassAtDate: Record<AssetClass, number>[]
): TrendSeriesBreakdown[] {
  const series: TrendSeriesBreakdown[] = [];
  for (const c of ASSET_CLASSES_FOR_BREAKDOWN) {
    const points = uniqueDates.map((date, idx) => ({
      date,
      total: roundMoney(byClassAtDate[idx][c])
    }));
    if (points.some((p) => p.total > 0)) {
      series.push({ assetClass: c, points });
    }
  }
  return series;
}

/** 内存快照上计算主折线 + hero + 分项，避免重复读盘解密（供 `queryTrendDashboardBundle` 与单接口复用） */
function queryStoredMainTrendAndHeroSummaryFromSnapshots(
  snapshots: SnapshotRecord[],
  mainTrendFilter: TrendFilter,
  customModules: { id: string; keywords: string[] }[]
): {
  mainTrend: TrendPoint[];
  heroSummary: DailySummary;
  mainBreakdown?: TrendSeriesBreakdown[];
} {
  const { uniqueDates, byClassAtDate } = computeMainTrendCumulativeByClassSeries(snapshots, customModules);
  const mainTrend =
    uniqueDates.length === 0
      ? []
      : uniqueDates.map((date, i) => {
          const byClass = byClassAtDate[i];
          const total =
            mainTrendFilter === "all"
              ? roundMoney(Object.values(byClass).reduce((sum, value) => sum + value, 0))
              : roundMoney(byClass[mainTrendFilter]);
          return { date, total };
        });
  const { total, byClass } = combinedSummaryFromSnapshotList(snapshots, customModules, "all");
  const mainBreakdown =
    mainTrendFilter === "all" && mainTrend.length
      ? buildMainTrendBreakdownSeriesFromCumulative(uniqueDates, byClassAtDate)
      : undefined;
  return {
    mainTrend,
    heroSummary: { date: "combined-latest", total, byClass },
    ...(mainBreakdown?.length ? { mainBreakdown } : {})
  };
}

function queryPlatformTrendSeriesFullFromSnapshots(
  snapshots: SnapshotRecord[],
  platform: PlatformTrendFilter,
  filter: TrendFilter = "all"
): { primary: TrendPoint[]; breakdown?: TrendSeriesBreakdown[] } {
  const platformSnapshots = snapshots
    .filter((snapshot) => collectPlatformAssetsFromSnapshot(snapshot, platform).length > 0)
    .sort((left, right) => left.importDate.localeCompare(right.importDate) || left.id - right.id);
  const dates = [...new Set(platformSnapshots.map((snapshot) => snapshot.importDate))];
  const latestByBucket = new Map<string, SnapshotRecord>();
  const byDateClass = new Map<string, Record<AssetClass, number>>();
  let snapshotIndex = 0;

  for (const date of dates) {
    while (snapshotIndex < platformSnapshots.length && platformSnapshots[snapshotIndex].importDate <= date) {
      const snapshot = platformSnapshots[snapshotIndex++];
      for (const bucketId of platformBuiltinBucketIds(platform)) {
        if (collectPlatformBucketAssetsFromSnapshot(snapshot, platform, bucketId).length) {
          latestByBucket.set(bucketId, snapshot);
        }
      }
    }
    const row = emptyByClassTotals();
    for (const [bucketId, snapshot] of latestByBucket) {
      mergeByClassTotals(row, sumAssetsByClass(collectPlatformBucketAssetsFromSnapshot(snapshot, platform, bucketId)));
    }
    byDateClass.set(date, row);
  }

  const sortedDates = [...byDateClass.keys()].sort((a, b) => a.localeCompare(b));
  const primary = sortedDates.map((date) => {
    const row = byDateClass.get(date)!;
    const total = filter === "all" ? roundMoney(ASSET_CLASSES_FOR_BREAKDOWN.reduce((s, c) => s + row[c], 0)) : row[filter];
    return { date, total };
  });
  if (filter !== "all") {
    return { primary };
  }
  const breakdown: TrendSeriesBreakdown[] = [];
  for (const c of ASSET_CLASSES_FOR_BREAKDOWN) {
    const points = sortedDates.map((date) => ({
      date,
      total: roundMoney(byDateClass.get(date)![c])
    }));
    if (points.some((p) => p.total > 0)) {
      breakdown.push({ assetClass: c, points });
    }
  }
  return { primary, breakdown: breakdown.length ? breakdown : undefined };
}

function queryCustomRecognitionTrendSeriesFullFromSnapshots(
  snapshots: SnapshotRecord[],
  keywords: string[],
  filter: TrendFilter = "all",
  moduleId?: string
): { primary: TrendPoint[]; breakdown?: TrendSeriesBreakdown[] } {
  const compactKws = keywords.map((k) => compactOcrSnippet(k.trim())).filter(Boolean);
  if (!moduleId && !compactKws.length) {
    return { primary: [] };
  }

  if (filter !== "all") {
    const totalsByDate = new Map<string, number>();
    for (const snapshot of snapshots) {
      const byPart = snapshotCustomModuleByClass(snapshot, moduleId, compactKws);
      if (!byPart) {
        continue;
      }
      const snapshotTotal = roundMoney(byPart[filter]);
      if (snapshotTotal > 0) {
        totalsByDate.set(
          snapshot.importDate,
          roundMoney((totalsByDate.get(snapshot.importDate) ?? 0) + snapshotTotal)
        );
      }
    }
    const primary = [...totalsByDate.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, total]) => ({ date, total: roundMoney(total) }));
    return { primary };
  }

  const byDateClass = new Map<string, Record<AssetClass, number>>();
  for (const snapshot of snapshots) {
    const byPart = snapshotCustomModuleByClass(snapshot, moduleId, compactKws);
    if (!byPart) {
      continue;
    }
    const date = snapshot.importDate;
    let row = byDateClass.get(date);
    if (!row) {
      row = emptyByClassTotals();
      byDateClass.set(date, row);
    }
    for (const c of ASSET_CLASSES_FOR_BREAKDOWN) {
      row[c] = roundMoney(row[c] + byPart[c]);
    }
  }
  const sortedDates = [...byDateClass.keys()].sort((a, b) => a.localeCompare(b));
  const primary = sortedDates.map((date) => {
    const row = byDateClass.get(date)!;
    const total = roundMoney(ASSET_CLASSES_FOR_BREAKDOWN.reduce((s, c) => s + row[c], 0));
    return { date, total };
  });
  const breakdown: TrendSeriesBreakdown[] = [];
  for (const c of ASSET_CLASSES_FOR_BREAKDOWN) {
    const points = sortedDates.map((date) => ({
      date,
      total: roundMoney(byDateClass.get(date)![c])
    }));
    if (points.some((p) => p.total > 0)) {
      breakdown.push({ assetClass: c, points });
    }
  }
  return { primary, breakdown: breakdown.length ? breakdown : undefined };
}

/**
 * 主资金趋势：每个日期点为「截至该日（含）」按首页同款规则合并后的总资产（或指定资产类别合计）。
 * 数据与顶部「目前为止总资产」同源（持久化快照列表），由存储计算，并非先画线再反推合计。
 */
export async function queryTrendSeries(
  filter: TrendFilter,
  customModules: { id: string; keywords: string[] }[] = []
): Promise<TrendPoint[]> {
  const store = await readStore();
  return buildMainTrendSeriesFromSnapshots(store.snapshots, filter, customModules);
}

/**
 * 单次读盘同时得到主折线序列与首页「目前为止总资产」。
 * 二者均由同一快照列表按规则独立算出，并列展示；折线末点与 hero 合计在「全部」筛选下口径一致。
 */
export async function queryStoredMainTrendAndHeroSummary(
  mainTrendFilter: TrendFilter,
  customModules: { id: string; keywords: string[] }[]
): Promise<{
  mainTrend: TrendPoint[];
  heroSummary: DailySummary;
  mainBreakdown?: TrendSeriesBreakdown[];
}> {
  const store = await readStore();
  return queryStoredMainTrendAndHeroSummaryFromSnapshots(store.snapshots, mainTrendFilter, customModules);
}

/** 平台趋势：各内置页面类型分别取最新快照后合并，避免重复导入同一页时重复计数。 */
export async function queryPlatformTrendSeriesFull(
  platform: PlatformTrendFilter,
  filter: TrendFilter = "all"
): Promise<{ primary: TrendPoint[]; breakdown?: TrendSeriesBreakdown[] }> {
  const store = await readStore();
  return queryPlatformTrendSeriesFullFromSnapshots(store.snapshots, platform, filter);
}

export async function queryPlatformTrendSeries(
  platform: PlatformTrendFilter,
  filter: TrendFilter = "all"
): Promise<TrendPoint[]> {
  return (await queryPlatformTrendSeriesFull(platform, filter)).primary;
}

/**
 * 自定义识别模块趋势。
 * 新快照：仅汇总 `assetBuckets` 中 `bucketId === moduleId` 的资产（与导入时分桶一致）。
 * 旧数据：仍按 OCR 关键词 + 内置/自定义行规则推断（`moduleId` 可省略时仅走旧逻辑，需有关键词）。
 */
export async function queryCustomRecognitionTrendSeriesFull(
  keywords: string[],
  filter: TrendFilter = "all",
  moduleId?: string
): Promise<{ primary: TrendPoint[]; breakdown?: TrendSeriesBreakdown[] }> {
  const store = await readStore();
  return queryCustomRecognitionTrendSeriesFullFromSnapshots(store.snapshots, keywords, filter, moduleId);
}

/** 首页一次刷新内各卡片筛选：三平台 + 主图 + 各自定义模块 */
export type TrendDashboardPlatformFilters = Record<PlatformTrendFilter, TrendFilter>;

export type TrendDashboardBundle = {
  mainTrend: TrendPoint[];
  heroSummary: DailySummary;
  mainBreakdown?: TrendSeriesBreakdown[];
  platform: Record<PlatformTrendFilter, { primary: TrendPoint[]; breakdown?: TrendSeriesBreakdown[] }>;
  customByModuleId: Record<string, { primary: TrendPoint[]; breakdown?: TrendSeriesBreakdown[] }>;
};

/**
 * 单次 `readStore`（一次解密）后计算主趋势、hero、三平台与各自定义模块折线，供 UI 刷新使用。
 */
export async function queryTrendDashboardBundle(
  customModules: { id: string; keywords: string[] }[],
  filters: {
    mainTrendFilter: TrendFilter;
    platform: TrendDashboardPlatformFilters;
    customModuleFilterById: Record<string, TrendFilter>;
  }
): Promise<TrendDashboardBundle> {
  const store = await readStore();
  return buildTrendDashboardBundleFromSnapshots(store.snapshots, customModules, filters);
}

/** Build every dashboard trend from one already loaded snapshot list. */
export function buildTrendDashboardBundleFromSnapshots(
  snapshots: SnapshotRecord[],
  customModules: { id: string; keywords: string[] }[],
  filters: {
    mainTrendFilter: TrendFilter;
    platform: TrendDashboardPlatformFilters;
    customModuleFilterById: Record<string, TrendFilter>;
  }
): TrendDashboardBundle {
  const { mainTrend, heroSummary, mainBreakdown } = queryStoredMainTrendAndHeroSummaryFromSnapshots(
    snapshots,
    filters.mainTrendFilter,
    customModules
  );
  const platform: TrendDashboardBundle["platform"] = {
    alipay: queryPlatformTrendSeriesFullFromSnapshots(snapshots, "alipay", filters.platform.alipay ?? "all"),
    cmb: queryPlatformTrendSeriesFullFromSnapshots(snapshots, "cmb", filters.platform.cmb ?? "all"),
    wechat: queryPlatformTrendSeriesFullFromSnapshots(snapshots, "wechat", filters.platform.wechat ?? "all")
  };
  const customByModuleId: TrendDashboardBundle["customByModuleId"] = {};
  for (const m of customModules) {
    const f = filters.customModuleFilterById[m.id] ?? "all";
    customByModuleId[m.id] = queryCustomRecognitionTrendSeriesFullFromSnapshots(snapshots, m.keywords, f, m.id);
  }
  return {
    mainTrend,
    heroSummary,
    ...(mainBreakdown?.length ? { mainBreakdown } : {}),
    platform,
    customByModuleId
  };
}

export async function queryCustomRecognitionTrendSeries(
  keywords: string[],
  filter: TrendFilter = "all",
  moduleId?: string
): Promise<TrendPoint[]> {
  return (await queryCustomRecognitionTrendSeriesFull(keywords, filter, moduleId)).primary;
}

/** 仅汇总「指定自然日」内确认保存的快照（历史行为，首页已不再使用）。 */
export async function queryDailySummary(date = getTodayDate()): Promise<DailySummary> {
  const store = await readStore();
  const byClass = emptyByClassTotals();

  for (const snapshot of store.snapshots) {
    if (snapshot.importDate !== date) {
      continue;
    }
    for (const asset of snapshot.assets) {
      const add = Number.isFinite(asset.amount) ? asset.amount : 0;
      byClass[asset.assetClass] = roundMoney(byClass[asset.assetClass] + add);
    }
  }
  const total = roundMoney(Object.values(byClass).reduce((sum, value) => sum + value, 0));
  return { date, total, byClass };
}

function isSnapshotNewerThan(a: SnapshotRecord, b: SnapshotRecord): boolean {
  const d = b.importDate.localeCompare(a.importDate);
  if (d !== 0) {
    return d > 0;
  }
  return b.id > a.id;
}

/** 在「按 importDate、id 递增」扫描快照时，用当前候选与已有最优比较并保留较新者 */
function pickNewerSnapshotCandidate(current: SnapshotRecord | null, candidate: SnapshotRecord): SnapshotRecord {
  if (!current) {
    return candidate;
  }
  return isSnapshotNewerThan(current, candidate) ? candidate : current;
}

function pickLatestSnapshot(snapshots: SnapshotRecord[]): SnapshotRecord | null {
  if (!snapshots.length) {
    return null;
  }
  return snapshots.reduce((best, s) => (isSnapshotNewerThan(best, s) ? s : best));
}

function sumAssetsByClass(assets: ParsedAsset[], filter?: (asset: ParsedAsset) => boolean): Record<AssetClass, number> {
  const byClass = emptyByClassTotals();
  for (const asset of assets) {
    if (filter && !filter(asset)) {
      continue;
    }
    const add = Number.isFinite(asset.amount) ? asset.amount : 0;
    byClass[asset.assetClass] = roundMoney(byClass[asset.assetClass] + add);
  }
  return byClass;
}

function mergeByClassTotals(target: Record<AssetClass, number>, part: Record<AssetClass, number>): void {
  (Object.keys(part) as AssetClass[]).forEach((k) => {
    target[k] = roundMoney(target[k] + part[k]);
  });
}

function findLatestPlatformSnapshotsByBucketInList(
  snapshots: SnapshotRecord[],
  platform: PlatformTrendFilter
): Map<string, SnapshotRecord> {
  const latestByBucket = new Map<string, SnapshotRecord>();
  for (const snapshot of snapshots) {
    for (const bucketId of platformBuiltinBucketIds(platform)) {
      if (!collectPlatformBucketAssetsFromSnapshot(snapshot, platform, bucketId).length) {
        continue;
      }
      latestByBucket.set(bucketId, pickNewerSnapshotCandidate(latestByBucket.get(bucketId) ?? null, snapshot));
    }
  }
  return latestByBucket;
}

/** 与 `findLatestCustomModuleSnapshotInList` 的候选条件一致，供增量扫描复用 */
function snapshotQualifiesAsCustomModuleLatestCandidate(
  snap: SnapshotRecord,
  moduleId: string,
  compactKws: string[]
): boolean {
  if (snap.assetBuckets?.length) {
    return snap.assetBuckets.some((b) => b.bucketId === moduleId && b.assets.length > 0);
  }
  if (!snap.assets.length) {
    return false;
  }
  if (!compactKws.length) {
    return false;
  }
  if (!snapshotOcrMatchesCustomModuleKeywords(snap, compactKws)) {
    return false;
  }
  if (snapshotHasBuiltInTemplateAssets(snap)) {
    return snap.assets.some((a) => a.source === "custom");
  }
  return true;
}

function findLatestCustomModuleSnapshotInList(
  snapshots: SnapshotRecord[],
  mod: { id: string; keywords: string[] }
): SnapshotRecord | null {
  const compactKws = mod.keywords.map((k) => compactOcrSnippet(k.trim())).filter(Boolean);
  const candidates = snapshots.filter((snap) => snapshotQualifiesAsCustomModuleLatestCandidate(snap, mod.id, compactKws));
  return pickLatestSnapshot(candidates);
}

/** 与 queryCombinedLatestSummary 相同合并规则，但仅从给定快照列表中选取「最新」 */
export function combinedSummaryFromSnapshotList(
  snapshots: SnapshotRecord[],
  customModules: { id: string; keywords: string[] }[],
  filter: TrendFilter
): { total: number; byClass: Record<AssetClass, number> } {
  const byClass = emptyByClassTotals();
  const platforms: PlatformTrendFilter[] = ["alipay", "cmb", "wechat"];

  for (const platform of platforms) {
    for (const [bucketId, snapshot] of findLatestPlatformSnapshotsByBucketInList(snapshots, platform)) {
      const part = sumAssetsByClass(collectPlatformBucketAssetsFromSnapshot(snapshot, platform, bucketId));
      mergeByClassTotals(byClass, part);
    }
  }

  for (const mod of customModules) {
    const snap = findLatestCustomModuleSnapshotInList(snapshots, mod);
    if (!snap) {
      continue;
    }
    mergeByClassTotals(byClass, sumAssetsForCustomModuleContribution(snap, mod));
  }

  const total =
    filter === "all"
      ? roundMoney(Object.values(byClass).reduce((sum, value) => sum + value, 0))
      : roundMoney(byClass[filter]);
  return { total, byClass };
}

/**
 * 首页「目前为止总资产」：从持久化快照列表按规则合并（与主资金折线图数据源相同，非由折线反算）。
 * 支付宝 / 招行 / 微信分别按内置页面类型取最近一次含该类资产的导入，再合并这些页面的资产；
 * 每个自定义识别模块：新数据取该模块 id 对应分桶的最近一次导入全额；旧数据仍按 OCR 关键词与内置/自定义行规则；再按资产类别合并。
 */
export async function queryCombinedLatestSummary(
  customModules: { id: string; keywords: string[] }[]
): Promise<DailySummary> {
  const store = await readStore();
  const { total, byClass } = combinedSummaryFromSnapshotList(store.snapshots, customModules, "all");
  return { date: "combined-latest", total, byClass };
}

export async function clearCurrentDateData(date = getTodayDate()): Promise<void> {
  const store = await readStore();
  store.snapshots = store.snapshots.filter((snapshot) => snapshot.importDate !== date);
  await writeStore(store);
}

/** 仅清空已确认导入的资产快照（折线图与首页统计来源）。不删除自定义识别模块、自定义 OCR 规则等其它 JSON。 */
export async function clearAllImportHistory(): Promise<void> {
  await readStore();
  await writeStore({ snapshots: [] });
}

function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildSeedTestAsset(
  name: string,
  source: ParsedAsset["source"],
  amount: number,
  assetClass: ParsedAsset["assetClass"] = "cash"
): ParsedAsset {
  return {
    name,
    amount,
    currency: "CNY",
    assetClass,
    source,
    confidence: 1,
    recognizedLabel: name,
    ruleSummary: `${name}  ${amount.toFixed(2)}  测试`
  };
}

const SEED_TEST_DAYS = 20;
const SEED_TEST_STEP = 10000;
const CLASS_BREAKDOWN_TEST_HASH_PREFIX = "seed-netwise-class-breakdown-";

const CLASS_BREAKDOWN_TEST_WEIGHTS: Array<{
  assetClass: AssetClass;
  label: string;
  weight: number;
}> = [
  { assetClass: "cash", label: "现金", weight: 0.4 },
  { assetClass: "fund", label: "基金", weight: 0.25 },
  { assetClass: "insurance", label: "保险", weight: 0.15 },
  { assetClass: "stock", label: "股票", weight: 0.1 },
  { assetClass: "wealth_management", label: "理财", weight: 0.1 }
];

/** Split a total into every asset class while preserving the exact cent total. */
export function splitClassBreakdownTestAmount(total: number): ParsedAsset[] {
  const totalCents = Math.max(0, Math.round((Number.isFinite(total) ? total : 0) * 100));
  let assignedCents = 0;
  return CLASS_BREAKDOWN_TEST_WEIGHTS.map(({ assetClass, label, weight }, index) => {
    const cents = index === CLASS_BREAKDOWN_TEST_WEIGHTS.length - 1
      ? totalCents - assignedCents
      : Math.round(totalCents * weight);
    assignedCents += cents;
    return buildSeedTestAsset(`分类测试·${label}`, "cmb_property", cents / 100, assetClass);
  });
}

/** 为支付宝 / 招行 / 微信三个内置趋势各写入 20 个时点：金额从 0 元起每档 +10000。会先移除已存在的测试快照再写入。 */
export async function seedDefaultModuleTestData(): Promise<{ snapshotsWritten: number }> {
  const store = await readStore();
  store.snapshots = store.snapshots.filter((s) => !s.seedTest);
  let nextId = store.snapshots.length ? Math.max(...store.snapshots.map((item) => item.id)) + 1 : 1;

  const start = new Date();
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() - (SEED_TEST_DAYS - 1));

  for (let j = 0; j < SEED_TEST_DAYS; j += 1) {
    const d = new Date(start);
    d.setDate(d.getDate() + j);
    const importDate = formatLocalYmd(d);
    const amount = j * SEED_TEST_STEP;
    const id = nextId;
    nextId += 1;
    const alipayA = buildSeedTestAsset("测试·支付宝", "alipay_wealth", amount);
    const cmbA = buildSeedTestAsset("测试·招商银行", "cmb_property", amount);
    const wxA = buildSeedTestAsset("测试·微信", "wechat_wallet", amount);
    store.snapshots.push({
      id,
      importDate,
      imageHashes: [`seed-netwise-default-mod-${id}`],
      assets: [alipayA, cmbA, wxA],
      assetBuckets: [
        { bucketId: "alipay_wealth", assets: [alipayA] },
        { bucketId: "cmb_property", assets: [cmbA] },
        { bucketId: "wechat_wallet", assets: [wxA] }
      ],
      seedTest: true
    });
  }

  await writeStore(store);
  return { snapshotsWritten: SEED_TEST_DAYS };
}

/**
 * Add uniquely tagged multi-class snapshots for the latest CMB dates. Each test snapshot
 * replaces the same date/bucket at the same total value, so aggregate assets stay unchanged.
 * `clearClassBreakdownTestData` removes only these tagged rows and reveals the original rows.
 */
export async function seedClassBreakdownTestData(): Promise<{ snapshotsWritten: number }> {
  const store = await readStore();
  store.snapshots = store.snapshots.filter(
    (snapshot) => !snapshot.imageHashes.some((hash) => hash.startsWith(CLASS_BREAKDOWN_TEST_HASH_PREFIX))
  );
  const baselineSnapshots = [...store.snapshots];
  const dates = [...new Set(
    baselineSnapshots
      .filter((snapshot) => collectPlatformBucketAssetsFromSnapshot(snapshot, "cmb", "cmb_property").length > 0)
      .map((snapshot) => snapshot.importDate)
  )].sort((a, b) => a.localeCompare(b)).slice(-5);

  const testSnapshots: SnapshotRecord[] = [];
  let nextId = baselineSnapshots.length ? Math.max(...baselineSnapshots.map((snapshot) => snapshot.id)) + 1 : 1;
  for (const date of dates) {
    let latest: SnapshotRecord | null = null;
    for (const snapshot of baselineSnapshots) {
      if (snapshot.importDate > date || !collectPlatformBucketAssetsFromSnapshot(snapshot, "cmb", "cmb_property").length) {
        continue;
      }
      if (!latest || isSnapshotNewerThan(latest, snapshot)) {
        latest = snapshot;
      }
    }
    if (!latest) continue;
    const originalAssets = collectPlatformBucketAssetsFromSnapshot(latest, "cmb", "cmb_property");
    const total = roundMoney(originalAssets.reduce((sum, asset) => sum + (Number.isFinite(asset.amount) ? asset.amount : 0), 0));
    if (total <= 0) continue;

    const assets = splitClassBreakdownTestAmount(total);
    const id = nextId++;
    testSnapshots.push({
      id,
      importDate: date,
      imageHashes: [`${CLASS_BREAKDOWN_TEST_HASH_PREFIX}${id}`],
      assets,
      assetBuckets: [{ bucketId: "cmb_property", assets }],
      seedTest: true
    });
  }

  if (testSnapshots.length < 2) {
    throw new Error("需要至少两天有效的招行资产快照才能生成分类折线测试数据。");
  }
  store.snapshots.push(...testSnapshots);
  await writeStore(store);
  return { snapshotsWritten: testSnapshots.length };
}

/** Remove only the unique multi-class chart fixture snapshots. */
export async function clearClassBreakdownTestData(): Promise<number> {
  const store = await readStore();
  const before = store.snapshots.length;
  store.snapshots = store.snapshots.filter(
    (snapshot) => !snapshot.imageHashes.some((hash) => hash.startsWith(CLASS_BREAKDOWN_TEST_HASH_PREFIX))
  );
  await writeStore(store);
  return before - store.snapshots.length;
}

/** 仅删除带 seedTest 标记的快照，不影响真实导入记录。 */
export async function clearSeedTestData(): Promise<number> {
  const store = await readStore();
  const before = store.snapshots.length;
  store.snapshots = store.snapshots.filter((s) => !s.seedTest);
  await writeStore(store);
  return before - store.snapshots.length;
}

const DEV_CLIENT_SEED_MARKER = "netwise-dev-client-seed-once.flag";

function isReactNativeDevBundle(): boolean {
  return typeof __DEV__ !== "undefined" && __DEV__;
}

/**
 * 开发调试（Metro / dev client）时：若本机从未写过标记文件，则自动写入测试数据一次。
 * Release APK 中 __DEV__ 为 false，不会执行。
 * 与真机 APK 的数据互不共享（模拟器与手机、或不同包名实例各自一份存储）。
 */
export async function ensureDevClientSeedTestDataOnce(): Promise<boolean> {
  if (!isReactNativeDevBundle() || !FileSystem.documentDirectory) {
    return false;
  }
  const markerUri = `${FileSystem.documentDirectory}${DEV_CLIENT_SEED_MARKER}`;
  const info = await FileSystem.getInfoAsync(markerUri);
  if (info.exists) {
    return false;
  }
  await seedDefaultModuleTestData();
  await FileSystem.writeAsStringAsync(markerUri, new Date().toISOString(), {
    encoding: FileSystem.EncodingType.UTF8
  });
  return true;
}

/** 调试：读取并序列化已持久化的快照（OCR 单条过长时截断，避免界面卡顿） */
export async function exportPersistedSnapshotsJsonForDebug(truncateOcrAt = 500): Promise<string> {
  const store = await readStore();
  const snapshots = store.snapshots.map((s) => ({
    id: s.id,
    importDate: s.importDate,
    imageHashes: s.imageHashes,
    assets: s.assets,
    assetBuckets: s.assetBuckets,
    seedTest: s.seedTest,
    ocrTexts: s.ocrTexts?.map((t) =>
      typeof t === "string" && t.length > truncateOcrAt
        ? `${t.slice(0, truncateOcrAt)}…[截断 全文${t.length}字]`
        : t
    )
  }));
  return JSON.stringify(
    { exportedAt: new Date().toISOString(), snapshotCount: snapshots.length, snapshots },
    null,
    2
  );
}

async function backupCorruptMainStoreFile(sourceUri: string): Promise<string | null> {
  const base = FileSystem.documentDirectory;
  if (!base) {
    return null;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destUri = `${base}netwise-asset-history.corrupt.${stamp}.bak`;
  try {
    await FileSystem.copyAsync({ from: sourceUri, to: destUri });
    return destUri;
  } catch (backupErr) {
    console.warn("Failed to backup corrupt asset store file", backupErr);
    return null;
  }
}

async function readStore(): Promise<StorePayload> {
  const fileUri = getStoreFileUri();
  const fileInfo = await FileSystem.getInfoAsync(fileUri);
  if (!fileInfo.exists) {
    corruptMainStoreBackupAttempted = false;
    return { snapshots: [] };
  }

  const raw = await FileSystem.readAsStringAsync(fileUri);
  const encryptionKey = await getEncryptionKey();
  try {
    const payload = decryptJson<StorePayload>(raw, encryptionKey);
    corruptMainStoreBackupAttempted = false;
    return {
      snapshots: Array.isArray(payload.snapshots) ? payload.snapshots : []
    };
  } catch (error) {
    console.error("Failed to decrypt asset store", error);
    let backupUri: string | null = null;
    let triedBackupThisInvocation = false;
    if (!corruptMainStoreBackupAttempted) {
      backupUri = await backupCorruptMainStoreFile(fileUri);
      corruptMainStoreBackupAttempted = true;
      triedBackupThisInvocation = true;
    }
    const backupHint = backupUri
      ? `已将无法解密的加密库文件备份到：\n${backupUri}\n\n`
      : triedBackupThisInvocation
        ? "自动备份未成功，原加密文件仍在原位置，请勿当作「无数据」继续操作。\n\n"
        : "本次未再次备份（本会话内已对损坏文件尝试过备份）。\n\n";
    const tail =
      "无法解密资产快照。可能原因：口令变更、文件损坏或存储被篡改。在问题解决前，请勿使用「确认并记录」或「清空全部导入」覆盖原文件；可尝试从备份恢复或在重装前导出数据。";
    throw new AssetStoreDecryptError(backupHint + tail, backupUri, { cause: error });
  }
}

async function writeStore(store: StorePayload): Promise<void> {
  const fileUri = getStoreFileUri();
  const tmpUri = getStoreTempFileUri();
  const encryptionKey = await getEncryptionKey();
  const payload = encryptJson(store, encryptionKey);
  await FileSystem.writeAsStringAsync(tmpUri, payload, {
    encoding: FileSystem.EncodingType.UTF8
  });
  try {
    await FileSystem.moveAsync({ from: tmpUri, to: fileUri });
  } catch (firstErr) {
    try {
      const destInfo = await FileSystem.getInfoAsync(fileUri);
      if (destInfo.exists) {
        await FileSystem.deleteAsync(fileUri, { idempotent: true });
      }
      await FileSystem.moveAsync({ from: tmpUri, to: fileUri });
    } catch (secondErr) {
      console.error("writeStore: move temp to main failed", secondErr);
      try {
        await FileSystem.deleteAsync(tmpUri, { idempotent: true });
      } catch {
        /* ignore */
      }
      throw firstErr instanceof Error ? firstErr : secondErr instanceof Error ? secondErr : new Error(String(secondErr));
    }
  }
}

function emptyByClassTotals(): Record<AssetClass, number> {
  return {
    cash: 0,
    fund: 0,
    insurance: 0,
    stock: 0,
    wealth_management: 0
  };
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

/** 快照中是否存在内置模板解析出的资产（非自定义 OCR 规则） */
function snapshotHasBuiltInTemplateAssets(snapshot: SnapshotRecord): boolean {
  return snapshot.assets.some((a) => a.source !== "custom");
}

function snapshotOcrMatchesCustomModuleKeywords(snapshot: SnapshotRecord, compactKws: string[]): boolean {
  const compact = buildSnapshotOcrCompact(snapshot.ocrTexts);
  return keywordsAnyMatchInCompactOcr(compact, compactKws);
}

/** 旧快照（无 assetBuckets）：自定义模块在合并汇总中的金额规则 */
function legacyFlatCustomModuleContribution(snapshot: SnapshotRecord): Record<AssetClass, number> {
  if (snapshotHasBuiltInTemplateAssets(snapshot)) {
    return sumAssetsByClass(snapshot.assets, (a) => a.source === "custom");
  }
  return sumAssetsByClass(snapshot.assets);
}

/**
 * 某快照对指定自定义模块的资产类合计：有分桶时只读 `bucketId === mod.id`；否则走旧 OCR+行来源规则。
 */
function sumAssetsForCustomModuleContribution(
  snapshot: SnapshotRecord,
  mod: { id: string; keywords: string[] }
): Record<AssetClass, number> {
  if (snapshot.assetBuckets?.length) {
    const bucket = snapshot.assetBuckets.find((b) => b.bucketId === mod.id);
    if (bucket?.assets.length) {
      return sumAssetsByClass(bucket.assets);
    }
    return emptyByClassTotals();
  }
  return legacyFlatCustomModuleContribution(snapshot);
}

/** 自定义模块趋势 / 分项：返回该快照对该模块的贡献，若不适用则 null */
function snapshotCustomModuleByClass(
  snapshot: SnapshotRecord,
  moduleId: string | undefined,
  keywordsCompact: string[]
): Record<AssetClass, number> | null {
  if (moduleId && snapshot.assetBuckets?.length) {
    const bucket = snapshot.assetBuckets.find((b) => b.bucketId === moduleId);
    if (!bucket?.assets.length) {
      return null;
    }
    return sumAssetsByClass(bucket.assets);
  }
  if (!snapshot.assets.length) {
    return null;
  }
  if (!keywordsCompact.length) {
    return null;
  }
  if (!snapshotOcrMatchesCustomModuleKeywords(snapshot, keywordsCompact)) {
    return null;
  }
  if (snapshotHasBuiltInTemplateAssets(snapshot) && !snapshot.assets.some((a) => a.source === "custom")) {
    return null;
  }
  return legacyFlatCustomModuleContribution(snapshot);
}

function belongsToPlatform(source: ScreenType, platform: PlatformTrendFilter): boolean {
  if (source === "custom") {
    return false;
  }
  if (platform === "cmb") {
    return source === "cmb_property" || source === "cmb_wealth";
  }
  if (platform === "alipay") {
    return source === "alipay_wealth" || source === "alipay_fund";
  }
  return source === "wechat_wallet";
}

/** 内置 App 页面对应快照分桶 id（与 resolveSnapshotBucketIdFromParseResult 一致） */
function platformBuiltinBucketIds(platform: PlatformTrendFilter): readonly string[] {
  if (platform === "cmb") {
    return ["cmb_property", "cmb_wealth"];
  }
  if (platform === "alipay") {
    return ["alipay_wealth", "alipay_fund"];
  }
  return ["wechat_wallet"];
}

/**
 * 某快照计入「支付宝 / 招行 / 微信」平台折线的资产列表。
 * 新快照：合并该平台下所有内置类型分桶内的行（含 OCR 自定义规则产生的 `source===custom`，与导入页同一桶口径一致）。
 * 旧快照：仍按 `source` 过滤。
 */
function collectPlatformAssetsFromSnapshot(snapshot: SnapshotRecord, platform: PlatformTrendFilter): ParsedAsset[] {
  return platformBuiltinBucketIds(platform).flatMap((bucketId) =>
    collectPlatformBucketAssetsFromSnapshot(snapshot, platform, bucketId)
  );
}

function collectPlatformBucketAssetsFromSnapshot(
  snapshot: SnapshotRecord,
  platform: PlatformTrendFilter,
  bucketId: string
): ParsedAsset[] {
  if (!platformBuiltinBucketIds(platform).includes(bucketId)) {
    return [];
  }
  if (snapshot.assetBuckets?.length) {
    return snapshot.assetBuckets.find((bucket) => bucket.bucketId === bucketId)?.assets ?? [];
  }
  return snapshot.assets.filter((asset) => asset.source === bucketId && belongsToPlatform(asset.source, platform));
}
