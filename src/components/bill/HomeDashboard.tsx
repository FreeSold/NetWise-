import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { usePalette } from "../../app/theme";
import { queryBillEntries, saveBillChange } from "../../storage/billHistoryDb";
import { Button, Editor, useStyles } from "./BillForms";
import { BILL_PLATFORM_LABEL, BILL_TRADE_TYPE_LABEL, localDay, toEntry, type Draft } from "./model";
import { currentMonthKey, currentMonthSummary, recentMonthTrends, shiftMonth } from "./billHomeSummary";
import { TrendLineChart } from "../TrendLineChart";
import { ActionToolbar } from "../ActionToolbar";

type Props = { top: number; assetTotal: number; assetReady: boolean; assetError?: string | null; onBills: (month: string) => void; onBillEntry: (month: string, id: string) => void; onAssets: () => void; onImportAssets: () => void };
function money(amount: number) {
  return amount.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function HomeDashboard({ top, assetTotal, assetReady, assetError, onBills, onBillEntry, onAssets, onImportAssets }: Props) {
  const s = useStyles();
  const theme = usePalette();
  const { width, fontScale } = useWindowDimensions();
  const compactLayout = width < 340 || fontScale > 1.2;
  const cardPadding = compactLayout ? 12 : 20;
  const compactCardStyle = compactLayout ? { gap: 6 } : null;
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof queryBillEntries>>>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const refreshEntries = useCallback(async () => {
    try {
      const rows = await queryBillEntries();
      setEntries(rows);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refreshEntries();
  }, [refreshEntries]);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey);
  const summary = useMemo(() => currentMonthSummary(entries, selectedMonth), [entries, selectedMonth]);
  const trend = useMemo(() => recentMonthTrends(entries, selectedMonth), [entries, selectedMonth]);
  const hasTrendData = trend.income.some(point => point.total > 0) || trend.expense.some(point => point.total > 0);
  const selectedYear = Number(summary.month.slice(0, 4));
  const monthLabel = `${selectedYear !== new Date().getFullYear() ? `${selectedYear}年` : ""}${Number(summary.month.slice(5))}月收支`;
  const openEditor = () => {
    const today = localDay();
    const day = selectedMonth === currentMonthKey() ? Number(today.slice(-2)) : Math.min(
      Number(today.slice(-2)),
      new Date(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0).getDate()
    );
    const date = `${selectedMonth}-${String(day).padStart(2, "0")}`;
    setDraft({ id: `home-${Date.now()}`, date, type: "expense",
      platform: "other", tradeType: "other", description: "", amount: "" });
  };
  async function save(nextDraft: Draft) {
    if (saving) return;
    setSaving(true);
    try {
      const rows = await saveBillChange({ add: [toEntry(nextDraft)] });
      setEntries(rows);
      setFailed(false);
      setDraft(null);
    } catch {
      Alert.alert("未能确认账单已保存", "已保留填写内容。你可以在当前表单重试。如果仍然失败，请到「账单」核对这笔记录。");
    } finally {
      setSaving(false);
    }
  }
  return <View style={{ flex: 1, backgroundColor: theme.page, paddingTop: top }}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: compactLayout ? 8 : 16, paddingBottom: 16, gap: compactLayout ? 8 : 14 }}>
      <View style={[s.card, compactCardStyle, { padding: cardPadding, backgroundColor: theme.soft }]}>
        <View style={[s.between, { flexWrap: "wrap" }]}>
          <Text style={[s.title, { color: theme.ink }]}>资产总览</Text>
          <Pressable accessibilityRole="button" onPress={onAssets} hitSlop={8} style={{ maxWidth: "100%" }}>
            <Text style={{ color: theme.accent, fontWeight: "700" }}>平台与分类趋势 ›</Text>
          </Pressable>
        </View>
        <Text style={s.sub}>当前总资产</Text>
        {assetReady ? <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.ink, fontSize: 38, fontWeight: "800", fontVariant: ["tabular-nums"] }}>
          ¥{money(assetTotal)}
        </Text> : <Text style={[s.value, { color: theme.ink }]}>{assetError ? "暂时无法读取" : "正在读取…"}</Text>}
      </View>

      <View style={[s.card, compactCardStyle, { padding: cardPadding, backgroundColor: theme.soft }]}>
        <View style={[s.between, { flexWrap: "wrap" }]}>
          <Text style={[s.title, { color: theme.ink, flexShrink: 1 }]}>NetWise · {monthLabel}</Text>
          <View style={[s.line, { flexWrap: "wrap", flexShrink: 1, justifyContent: "flex-end" }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="上一个月" onPress={() => setSelectedMonth(month => shiftMonth(month, -1))} hitSlop={8}>
              <Text style={{ color: theme.accent, fontWeight: "700", fontSize: 18 }}>‹</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="下一个月" onPress={() => setSelectedMonth(month => shiftMonth(month, 1))} hitSlop={8}
              disabled={selectedMonth >= currentMonthKey()}>
              <Text style={{ color: selectedMonth >= currentMonthKey() ? theme.muted : theme.accent, fontWeight: "700", fontSize: 18 }}>›</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => onBills(selectedMonth)}>
              <Text style={{ color: theme.accent, fontWeight: "700" }}>查看账单</Text>
            </Pressable>
          </View>
        </View>
        {failed ? <Text style={s.warning}>账单暂时无法读取。资产和 OCR 功能仍可继续使用。</Text> : loading ? <Text style={s.sub}>正在读取账单…</Text> : <View style={s.line}>
          <View style={s.fill}><Text style={s.sub}>支出</Text><Text numberOfLines={1} adjustsFontSizeToFit style={[s.value, s.expense, { fontSize: 27 }]}>−¥{money(summary.totalExpense)}</Text></View>
          <View style={s.fill}><Text style={s.sub}>收入</Text><Text numberOfLines={1} adjustsFontSizeToFit style={[s.value, s.income, { fontSize: 27 }]}>+¥{money(summary.totalIncome)}</Text></View>
        </View>}
        {!failed && !loading && <View style={[s.between, { borderTopWidth: 1, borderColor: theme.line, paddingTop: 10 }]}>
          <Text style={s.sub}>{monthLabel.slice(0, -2)}结余</Text><Text style={[s.value, { color: theme.ink }]}>¥{money(summary.balance)}</Text>
        </View>}
      </View>
      <View style={s.card}>
        <View style={[s.between, { flexWrap: "wrap" }]}>
          <Text style={s.title}>近半年收支</Text>
          <Button text="账单趋势 ›" onPress={() => onBills(selectedMonth)} />
        </View>
        <View style={s.line}>
          <Text style={[s.sub, s.expense]}>● 支出</Text>
          <Text style={[s.sub, s.income]}>● 收入</Text>
        </View>
        {loading ? <Text style={s.sub}>正在读取账单趋势…</Text> : failed ? <Text style={s.warning}>账单暂时无法读取，趋势数据不可用。</Text> : hasTrendData ? <View>
          <Text style={[s.sub, s.expense]}>支出</Text>
          <TrendLineChart points={trend.expense} primarySeriesLabel="支出" primarySeriesColor={s.expense.color} chartTextColor={theme.muted}
            chartHeight={132} rangeSummaryLabel="近六个月支出" xLabelCount={6}
            dateLabelFormatter={date => `${Number(date.slice(5, 7))}月`} />
          <Text style={[s.sub, s.income]}>收入</Text>
          <TrendLineChart points={trend.income} primarySeriesLabel="收入" primarySeriesColor={s.income.color} chartTextColor={theme.muted}
            chartHeight={132} rangeSummaryLabel="近六个月收入" xLabelCount={6}
            dateLabelFormatter={date => `${Number(date.slice(5, 7))}月`} />
        </View> : <Text style={s.sub}>所选月份及之前五个月暂无账单趋势数据。</Text>}
      </View>
      <View style={s.card}>
        <View style={[s.between, { flexWrap: "wrap" }]}><Text style={[s.title, { flexShrink: 1 }]}>{monthLabel.slice(0, -2)}近期账单</Text><Button text="全部账单 ›" onPress={() => onBills(selectedMonth)} /></View>
        {loading ? <Text style={s.sub}>正在读取近期账单…</Text> : failed ? <Text style={s.warning}>账单读取失败，请进入账单页重试。</Text> : summary.recent.length ? summary.recent.map(row => <Pressable key={row.id} accessibilityRole="button"
          accessibilityLabel={`${row.date} ${row.type === "income" ? "收入" : "支出"} ${row.description || BILL_TRADE_TYPE_LABEL[row.tradeType]} ${money(row.amount)}元，查看详情`}
          style={s.row} onPress={() => onBillEntry(selectedMonth, row.id)}>
          <View style={[s.icon, { backgroundColor: theme.soft }]}><Text style={{ color: theme.accent, fontWeight: "700" }}>{row.type === "income" ? "入" : "支"}</Text></View>
          <View style={s.fill}><Text numberOfLines={1} style={s.text}>{row.description || BILL_TRADE_TYPE_LABEL[row.tradeType]}</Text><Text style={s.sub}>{row.date} · {BILL_PLATFORM_LABEL[row.platform]}</Text></View>
          <Text style={[s.value, row.type === "income" ? s.income : s.expense]}>{row.type === "income" ? "+" : "−"}¥{money(row.amount)}</Text>
        </Pressable>) : <View style={{ gap: 8 }}><Text style={s.sub}>{monthLabel.slice(0, -2)}还没有账单记录。</Text><Button text="记下一笔" active onPress={openEditor} /></View>}
      </View>
    </ScrollView>
    <ActionToolbar actions={[
      { label: "＋ 记一笔", primary: true, onPress: openEditor },
      { label: "▧ 导入资产截图", onPress: onImportAssets }
    ]} />
    {draft && <Editor initial={draft} busy={saving} batch={false} onClose={() => setDraft(null)} onSave={save} />}
  </View>;
}
