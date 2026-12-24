import { afterLabel, pairLines, readAmount, type OcrLine, type AmountMatch } from "../ocr/amounts";
import {
  OCR_CUSTOM_MODULE_SCOPE_PREFIX,
  type CustomRecognitionModule,
  type OcrCustomRule,
  type OcrRuleScreenScope,
  type ParseResult,
  type ParsedAsset,
  type ScreenType
} from "../domain/types";
import { normalizeOcrRuleScreenScope } from "../storage/ocrRuleScopeNormalize";
import { buildRuleSummary, safeAsset } from "./shared";

type Template = {
  type: Exclude<ScreenType, "custom">;
  keywords: string[];
  parse: (raw: Scan) => ParsedAsset[];
};

type Scan = { lines: string[]; positioned: boolean; warnings: string[] };

function toLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function includesAny(text: string, words: string[]): boolean {
  return words.some((word) => text.includes(word));
}

function firstAmountInTail(tail: string): { amount?: AmountMatch; hasMoreAmounts: boolean } {
  const signedTail = /^\s*[+＋−-]/.test(tail);
  const direct = signedTail ? undefined : afterLabel(tail);
  if (direct) return { amount: direct, hasMoreAmounts: false };

  const allMatches = [...tail.matchAll(/(?:^|[^\d,.])([+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?![\d,.])/g)]
    .filter((match) => !/^\s*[%％期只个份次年月万亿]/.test(tail.slice((match.index ?? 0) + match[0].length)));
  const matches = allMatches.filter((match) => !/^[+−-]/.test(match[1]));
  if (!matches.length) return { hasMoreAmounts: allMatches.length > 1 };

  // A row can show a balance followed by today's earnings. Prefer a decimal money
  // token so counts such as "基金 2只 10,272.56" do not win over the balance.
  const selected = matches.find((match) => match[1].includes(".")) ?? matches[0];
  const amount = readAmount(selected[1]);
  return { amount, hasMoreAmounts: allMatches.length > 1 };
}

function pickAmountByLabelWithMeta(
  scan: Scan, label: string | string[],
  options: { excludeKeywords?: string[]; lookAheadLines?: number; custom?: boolean } = {}
) {
  const labels = Array.isArray(label) ? label : [label];
  const candidates: Array<AmountMatch & { matchedLabel: string; rank: number }> = [];
  scan.lines.forEach((original, i) => {
    const line = original.replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "$1");
    const compactLine = options.custom ? compactForMatch(line) : line;
    const matchedLabel = labels
      .filter((candidate) => {
        const text = options.custom ? compactLine : line;
        const index = text.indexOf(candidate);
        if (index < 0) return false;
        const next = text[index + candidate.length];
        // A short label must not claim a longer Chinese label (零钱 vs 零钱通).
        return !next || !/[\u3400-\u9fff]/.test(next);
      })
      .sort((a, b) => b.length - a.length)[0];
    if (!matchedLabel || includesAny(line, options.excludeKeywords ?? [])) return;
    let tail: string;
    if (line.includes(matchedLabel)) {
      tail = line.slice(line.indexOf(matchedLabel) + matchedLabel.length);
    } else {
      // Custom Latin anchors can be split by OCR spaces. Preserve spacing in the number.
      const compact = compactForMatch(line);
      const count = compact.indexOf(matchedLabel) + matchedLabel.length;
      let end = 0;
      for (let n = 0; n < count && end < line.length; end++) if (!/\s/.test(line[end])) n++;
      tail = line.slice(end);
    }
    const tailAmount = firstAmountInTail(tail);
    let amount = tailAmount.amount;
    if (amount && tailAmount.hasMoreAmounts) {
      scan.warnings.push(`“${matchedLabel}”后有多个金额，已取最靠前的金额，请核对。`);
    }
    let rank = 0;
    if (!amount && options.custom && !/[％%]/.test(tail) && !/^\s*[+＋−-]/.test(tail)) {
      const suffix = tail.match(/^[^0-9０-９+−-]*?([+−-]?[0-9０-９].*)$/);
      if (suffix) amount = readAmount(suffix[1]);
    }
    const yieldOnlyTail = /^\s*[+＋]\s*\d[\d,.]*\s*$/.test(tail);
    if (!amount && ((!scan.positioned && /^[\s:：（）()元]*$/.test(tail)) || yieldOnlyTail)) {
      for (let step = 1; step <= (options.lookAheadLines ?? 1); step++) {
        const next = scan.lines[i + step];
        if (!next) break;
        // Only borrow a standalone amount row. A nearby labeled row can belong
        // to another asset (for example 总资产 followed by 基金 200).
        amount = readAmount(next);
        if (amount) { rank = step; break; }
        if (/[0-9收益]/.test(next)) break;
      }
    }
    if (amount && amount.value >= 0) candidates.push({ ...amount, matchedLabel, rank });
  });
  const best = candidates.sort((a,b) => a.rank - b.rank)[0];
  if (!best) return null;
  if (candidates.some(c => c.value !== best.value))
    scan.warnings.push(`“${best.matchedLabel}”匹配到多个金额，请核对。`);
  if (best.corrected) scan.warnings.push(`“${best.matchedLabel}”含疑似字母 O，已按 0 识别，请核对。`);
  return { amount: best.value, matchedLabel: best.matchedLabel };
}

function parseByLineRules(
  raw: Scan,
  source: Exclude<ScreenType, "custom">,
  rules: Array<{
    name: string;
    label: string | string[];
    assetClass: ParsedAsset["assetClass"];
    excludeKeywords?: string[];
    lookAheadLines?: number;
    displayLabel?: string;
  }>
): ParsedAsset[] {
  return rules
    .map((rule) => {
      const picked = pickAmountByLabelWithMeta(raw, rule.label, rule);
      if (!picked) {
        return null;
      }
      const { amount, matchedLabel } = picked;
      const displayLabel = rule.displayLabel ?? (matchedLabel.trim() || rule.name);
      return safeAsset({
        name: displayLabel,
        amount,
        assetClass: rule.assetClass,
        source,
        confidence: 0.9,
        recognizedLabel: displayLabel,
        ruleSummary: buildRuleSummary(displayLabel, amount, rule.assetClass)
      });
    })
    .filter((item): item is ParsedAsset => item !== null);
}

function compactForMatch(text: string): string {
  return text.replace(/\s+/g, "");
}

function ruleScreenScopeAllows(
  rule: OcrCustomRule,
  detectedScreen: ParseResult["screenType"],
  compactOcr: string,
  customModuleById: Map<string, CustomRecognitionModule>
): boolean {
  const scope: OcrRuleScreenScope =
    normalizeOcrRuleScreenScope(rule.screenScope) ?? (rule.screenScope ?? "any");
  if (scope === "any") {
    return true;
  }
  if (typeof scope === "string" && scope.startsWith(OCR_CUSTOM_MODULE_SCOPE_PREFIX)) {
    // 已识别为内置 App 页面时，资产只归该平台；不再用「仅某自定义模块」规则重复抽金额
    if (detectedScreen !== "unknown") {
      return false;
    }
    const moduleId = scope.slice(OCR_CUSTOM_MODULE_SCOPE_PREFIX.length);
    const mod = customModuleById.get(moduleId);
    if (!mod?.keywords.length) {
      return false;
    }
    const compactKws = mod.keywords.map((k) => compactForMatch(k.trim())).filter(Boolean);
    return compactKws.length > 0 && compactKws.some((k) => compactOcr.includes(k));
  }
  if (scope === "alipay") {
    return detectedScreen === "alipay_wealth" || detectedScreen === "alipay_fund";
  }
  if (scope === "cmb") {
    return detectedScreen === "cmb_property" || detectedScreen === "cmb_wealth";
  }
  return scope === detectedScreen;
}

function parseCustomRules(
  scan: Scan,
  raw: string,
  rules: OcrCustomRule[],
  detectedScreen: ParseResult["screenType"],
  customRecognitionModules: CustomRecognitionModule[]
): ParsedAsset[] {
  if (!rules.length) {
    return [];
  }
  const compactOcr = compactForMatch(raw);
  const customModuleById = new Map(customRecognitionModules.map((m) => [m.id, m]));
  const assets: ParsedAsset[] = [];

  for (const rule of rules) {
    if (!ruleScreenScopeAllows(rule, detectedScreen, compactOcr, customModuleById)) {
      continue;
    }
    const anchor = compactForMatch(rule.sourceSnippet.trim());
    if (!anchor || !compactOcr.includes(anchor)) {
      continue;
    }

    const picked = pickAmountByLabelWithMeta(scan, anchor, { custom: true });
    if (!picked) continue;
    const amount = picked.amount;
    const label = rule.recognizedContent.trim() || rule.sourceSnippet.trim();
    const built = safeAsset({
      name: label,
      amount,
      assetClass: rule.assetClass,
      source: "custom",
      confidence: 0.82,
      recognizedLabel: label,
      ruleSummary: buildRuleSummary(label, amount, rule.assetClass)
    });
    if (built) {
      assets.push(built);
    }
  }
  return assets;
}

const templates: Template[] = [
  {
    type: "cmb_property",
    keywords: ["招商银行", "总资产", "活期", "理财"],
    parse: (raw) =>
      parseByLineRules(raw, "cmb_property", [
        { name: "招行活钱", label: ["活钱", "活线"], displayLabel: "活钱", assetClass: "cash", excludeKeywords: ["收益"] },
        { name: "招行活期余额", label: "活期", assetClass: "cash", excludeKeywords: ["收益"] },
        { name: "招行存款", label: "存款", assetClass: "cash", excludeKeywords: ["收益"] },
        { name: "招行个人养老金", label: ["专项", "专項"], assetClass: "insurance", excludeKeywords: ["收益"] },
        { name: "招行理财持仓", label: "理财", assetClass: "wealth_management", excludeKeywords: ["收益", "昨日"] },
        { name: "招行基金持仓", label: "基金", assetClass: "fund", excludeKeywords: ["收益", "累计"] },
        {
          name: "招行黄金持仓",
          label: ["黄金", "黃金", "黃全", "贵金属"],
          assetClass: "stock",
          excludeKeywords: ["收益"],
          lookAheadLines: 2
        }
      ])
  },
  {
    type: "cmb_wealth",
    keywords: ["招商银行", "理财", "持有金额"],
    parse: (raw) =>
      parseByLineRules(raw, "cmb_wealth", [
        { name: "招行理财持仓", label: "持有金额", assetClass: "wealth_management", excludeKeywords: ["收益"] }
      ])
  },
  {
    type: "alipay_wealth",
    keywords: ["支付宝", "余额宝", "余颧宝", "借呗", "花呗", "储蓄1养老", "家庭保障"],
    parse: (raw) =>
      parseByLineRules(raw, "alipay_wealth", [
        { name: "支付宝余额宝", label: ["余额宝", "余颧宝", "余額宝"], assetClass: "cash", excludeKeywords: ["收益"] },
        { name: "支付宝基金持仓", label: "基金", assetClass: "fund", excludeKeywords: ["收益", "自选"] },
        {
          name: "支付宝养老储蓄",
          label: ["储蓄|养老", "储蓄1养老", "储蓄I养老", "储蓄养老", "养老"],
          assetClass: "insurance",
          excludeKeywords: ["收益"]
        },
        { name: "支付宝理财持仓", label: "理财", assetClass: "wealth_management", excludeKeywords: ["收益", "好礼"] }
      ])
  },
  {
    type: "alipay_fund",
    keywords: ["支付宝", "基金", "持有"],
    parse: (raw) =>
      parseByLineRules(raw, "alipay_fund", [
        { name: "支付宝基金持仓", label: "持有", assetClass: "fund", excludeKeywords: ["收益"] }
      ])
  },
  {
    type: "wechat_wallet",
    keywords: ["微信", "钱包", "零钱", "零钱通"],
    parse: (raw) =>
      parseByLineRules(raw, "wechat_wallet", [
        { name: "微信零钱", label: "零钱", assetClass: "cash", excludeKeywords: ["收益"] },
        { name: "微信零钱通", label: "零钱通", assetClass: "wealth_management", excludeKeywords: ["收益"] }
      ])
  }
];

/** 原「快捷分支」里出现过、且有助于招行页识别的补充词（已去重合并进各内置类型的计分词表） */
const BUILTIN_SCORING_EXTRA_KEYWORDS: Partial<Record<Template["type"], string[]>> = {
  alipay_wealth: ["余利宝"],
  cmb_property: ["活钱", "朝朝宝", "朝朝盈", "专项"],
  wechat_wallet: ["微信零钱", "微信钱包"]
};

/** 各内置页用于与自定义模块竞标的词表（与 templates 中 keywords 合并去重） */
const BUILTIN_SCORING_SPECS: Array<{ type: Template["type"]; keywords: string[] }> = templates.map((tpl) => {
  const extra = BUILTIN_SCORING_EXTRA_KEYWORDS[tpl.type] ?? [];
  const merged = [...tpl.keywords, ...extra];
  return { type: tpl.type, keywords: [...new Set(merged)] };
});

function countBuiltinKeywordHits(compactText: string, keywords: string[]): number {
  return keywords.filter((k) => k.length > 0 && compactText.includes(k)).length;
}

/** 自定义模块得分 = 该模块配置的关键词在 OCR 中命中条数（多词同时命中则更强） */
function countCustomModuleKeywordHits(compactOcr: string, mod: CustomRecognitionModule): number {
  const kws = mod.keywords.map((k) => compactForMatch(k.trim())).filter(Boolean);
  if (!kws.length) {
    return 0;
  }
  return kws.filter((k) => compactOcr.includes(k)).length;
}

/**
 * 页面类型：内置模板与自定义识别模块按「关键词命中条数」同台竞争，分高者胜。
 * 平局时优先内置模板：否则 `screenType` 会落在 `unknown` 且不会跑财产页/理财页等模板，活钱、黄金等仅模板能抽的行会丢失，且数据会进 `cm-*` 分桶导致招行内置折线读不到。
 */
function resolveScreenByKeywordCompetition(
  compactText: string,
  customRecognitionModules: CustomRecognitionModule[]
): {
  screenType: ScreenType | "unknown";
  customModuleDisplayLabels: string[];
  customModuleIds: string[];
} {
  let bestBuiltin: { type: Template["type"]; score: number } | null = null;
  // Generic fund and asset terms also occur on brokerage holdings pages.
  const isBrokerageHoldings = compactText.includes("人民币账户A股") &&
    includesAny(compactText, ["总市值", "持仓"]);
  for (const spec of BUILTIN_SCORING_SPECS) {
    if (isBrokerageHoldings) break;
    const s = countBuiltinKeywordHits(compactText, spec.keywords);
    if (s === 0) {
      continue;
    }
    if (!bestBuiltin || s > bestBuiltin.score) {
      bestBuiltin = { type: spec.type, score: s };
    }
  }

  let bestCustom: { score: number; labels: string[]; ids: string[] } | null = null;
  for (const mod of customRecognitionModules) {
    const s = countCustomModuleKeywordHits(compactText, mod);
    if (s === 0) {
      continue;
    }
    if (!bestCustom || s > bestCustom.score) {
      bestCustom = { score: s, labels: [mod.displayName], ids: [mod.id] };
    } else if (bestCustom && s === bestCustom.score) {
      if (!bestCustom.ids.includes(mod.id)) {
        bestCustom.labels.push(mod.displayName);
        bestCustom.ids.push(mod.id);
      }
    }
  }

  const bScore = bestBuiltin?.score ?? 0;
  const cScore = bestCustom?.score ?? 0;

  if (bScore === 0 && cScore === 0) {
    return { screenType: "unknown", customModuleDisplayLabels: [], customModuleIds: [] };
  }
  if (cScore === 0 && bestBuiltin) {
    return { screenType: bestBuiltin.type, customModuleDisplayLabels: [], customModuleIds: [] };
  }
  if (bScore === 0 && bestCustom) {
    return {
      screenType: "unknown",
      customModuleDisplayLabels: [...bestCustom.labels],
      customModuleIds: [...bestCustom.ids]
    };
  }
  if (cScore > bScore) {
    return {
      screenType: "unknown",
      customModuleDisplayLabels: [...bestCustom!.labels],
      customModuleIds: [...bestCustom!.ids]
    };
  }
  if (bScore > cScore && bestBuiltin) {
    return { screenType: bestBuiltin.type, customModuleDisplayLabels: [], customModuleIds: [] };
  }
  /** 同分且两边都有命中：用内置页跑模板，避免财产页活钱/黄金等仅模板规则的行丢失 */
  if (bScore === cScore && bestBuiltin && bestCustom && bScore > 0) {
    return { screenType: bestBuiltin.type, customModuleDisplayLabels: [], customModuleIds: [] };
  }
  return {
    screenType: "unknown",
    customModuleDisplayLabels: [...bestCustom!.labels],
    customModuleIds: [...bestCustom!.ids]
  };
}

export function parseOcrText(
  raw: string,
  customRules: OcrCustomRule[] = [],
  customRecognitionModules: CustomRecognitionModule[] = [],
  geometry: OcrLine[] = []
): ParseResult {
  const compactText = raw.replace(/\s+/g, "");
  const positioned = geometry.length > 0 && geometry.every(l => l.frame && l.frame.width > 0 && l.frame.height > 0);
  const warnings: string[] = [];
  if (geometry.some(l => l.confidence != null && l.confidence < 0.85 && /[0-9０-９]/.test(l.text))) {
    warnings.push("部分数字识别把握较低，请对照截图核对金额。");
  }
  const scan = { lines: positioned ? pairLines(geometry) : toLines(raw), positioned, warnings };
  const reportedTotal = pickAmountByLabelWithMeta(scan, "总资产")?.amount;
  const { screenType, customModuleDisplayLabels, customModuleIds } = resolveScreenByKeywordCompetition(
    compactText,
    customRecognitionModules
  );
  const customAssets = parseCustomRules(scan, raw, customRules, screenType, customRecognitionModules);
  const screenDisplayLabelFromModules =
    customModuleDisplayLabels.length > 0 ? customModuleDisplayLabels.join("、") : undefined;

  if (screenType === "unknown") {
    if (!customAssets.length) {
      warnings.push("暂未识别到支持的页面，请检查截图是否包含页面标题与金额。");
    }
    return {
      screenType,
      ...(screenDisplayLabelFromModules ? { screenDisplayLabel: screenDisplayLabelFromModules } : {}),
      ...(customModuleIds.length ? { customModuleIds } : {}),
      assets: customAssets,
      reportedTotal,
      warnings
    };
  }

  const template = templates.find((item) => item.type === screenType);
  const templateAssets = template ? template.parse(scan) : [];
  const assets = [...templateAssets, ...customAssets];

  if (!templateAssets.length && !customAssets.length) {
    warnings.push("识别到了页面类型，但未提取到金额。建议调整截图范围或在设置中添加自定义规则。");
  }

  return {
    screenType,
    ...(customModuleIds.length ? { customModuleIds } : {}),
    reportedTotal,
    assets,
    warnings
  };
}
