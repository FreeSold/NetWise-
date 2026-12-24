import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Pressable, Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import type { Engine } from "../../ocr/ocrSpace";
import { queryBillEntries, saveBillChange, type Change } from "../../storage/billHistoryDb";
import { BILL_PLATFORM_LABEL, BILL_TRADE_TYPE_LABEL, billDailyTrend, emptyFilter, localDay, periods, range,
  selectBills, toEntry, type BillEntry, type Draft, type Filter } from "./model";
import { Button, Editor, Filters, useStyles } from "./BillForms";
import { BatchImport } from "./BatchImport";
import { TrendLineChart } from "../TrendLineChart";
import { monthFilter } from "./billHomeSummary";
import { ActionToolbar } from "../ActionToolbar";

type Panel = { kind: "filter" | "import" } | { kind: "editor"; draft: Draft; existing: boolean };
type Props = { top: number; engine: Engine; initialMonth?: string; initialEntryId?: string };

function money(amount: number) {
  return amount.toLocaleString("zh-CN",{minimumFractionDigits:2, maximumFractionDigits:2});
}

export function BillPage({top,engine,initialMonth,initialEntryId}: Props) {
  const s = useStyles();
  const [entries,setEntries] = useState<BillEntry[]>([]);
  const [filter,setFilter] = useState<Filter>(() => initialMonth ? monthFilter(initialMonth) : emptyFilter);
  const [trendMode,setTrendMode] = useState<"net"|"expense"|"income">("net");
  const [panel,setPanel] = useState<Panel>();
  const [status,setStatus] = useState<"loading"|"ready"|"failed">("loading");
  const [saving,setSaving] = useState(false);
  const lock = useRef(false);
  const list = useRef<FlatList<BillEntry>>(null);
  const data = useMemo(()=>selectBills(entries,filter),[entries,filter]);
  const trend = useMemo(()=>billDailyTrend(entries,filter),[entries,filter]);

  useEffect(()=>{
    if (status !== "loading") return;
    let active = true;
    queryBillEntries().then(rows=>{
      if (active) {
        setEntries(rows);
        setStatus("ready");
        const target = initialEntryId ? rows.find(row => row.id === initialEntryId) : undefined;
        if (target) setPanel({kind:"editor",existing:true,draft:{...target,amount:target.amount.toFixed(2)}});
      }
    }).catch(()=>{ if (active) setStatus("failed"); });
    return ()=>{active=false;};
  },[status,initialEntryId]);

  function apply(f: Filter) {
    setFilter(f);
    setPanel(undefined);
    list.current?.scrollToOffset({offset:0,animated:false});
  }

  async function commit(change: Change) {
    if (lock.current || status !== "ready") return;
    lock.current = true;
    setSaving(true);
    try {
      const next = await saveBillChange(change);
      setEntries(next);
      setPanel(undefined);
      if ("add" in change) apply(emptyFilter);
    } catch {
      Alert.alert("账单未保存","请检查可用空间和账单文件后重试。");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  function remove(d: Draft) {
    Alert.alert("删除这笔账单？",d.date+"  "+d.description+"  ¥"+d.amount,[
      {text:"取消",style:"cancel"},
      {text:"删除",style:"destructive",onPress:()=>void commit({remove:d.id})}
    ]);
  }

  function add() {
    setPanel({kind:"editor",existing:false,draft:{ id:Crypto.randomUUID(),date:localDay(),
      type:"expense",platform:"other",tradeType:"other",description:"",amount:"" }});
  }
  const filtered = !!(filter.start || filter.end || filter.min || filter.max || filter.type ||
    filter.categories.length || filter.platforms.length || filter.search);
  const close = () => setPanel(undefined);
  const ready = status === "ready";
  return <View style={s.screen}>
    <FlatList ref={list} data={data.rows} keyExtractor={item=>item.id}
      contentContainerStyle={{paddingHorizontal:14,paddingTop:16+top,paddingBottom:18}}
      ListHeaderComponent={<View style={{gap:12}}>
        {ready && <>
          <View style={s.card}>
            <View style={s.line}>{periods.map(p=>{
              const span = range(p);
              return <Button key={p} text={p} fill active={filter.start===span.start && filter.end===span.end}
                onPress={()=>apply({...filter,...span})} />;
            })}</View>
            <Text style={s.sub}>{filtered ? "筛选后" : "全部"}结余（元）</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={s.balance}>{money(data.balance)}</Text>
            <View style={s.line}>
              <View style={s.fill}><Text style={s.sub}>收入</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[s.value,s.income]}>+{money(data.totalIncome)}</Text></View>
              <View style={s.fill}><Text style={s.sub}>支出</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[s.value,s.expense]}>−{money(data.totalExpense)}</Text></View>
            </View>
          </View>
          <View style={s.card}>
            <Text style={s.title}>{trendMode === "net" ? "每日收支净额（收入 − 支出，元）" : trendMode === "expense" ? "每日支出（元）" : "每日收入（元）"}</Text>
            <View style={s.line}>
              <Button text="净额" active={trendMode === "net"} onPress={()=>setTrendMode("net")} />
              <Button text="支出" active={trendMode === "expense"} onPress={()=>setTrendMode("expense")} />
              <Button text="收入" active={trendMode === "income"} onPress={()=>setTrendMode("income")} />
            </View>
            {trend[trendMode].length ? <TrendLineChart points={trend[trendMode]} primarySeriesLabel={trendMode === "net" ? "净额" : trendMode === "expense" ? "支出" : "收入"}
              dateLabelFormatter={date => date.slice(5)} /> :
              <Text style={s.sub}>所选范围暂无账单数据</Text>}
          </View>
          <View style={s.between}>
            <Text style={s.title}>交易明细 · {data.rows.length} 笔</Text>
            {filtered && <Button text="清除筛选" onPress={()=>apply(emptyFilter)} />}
          </View>
        </>}
      </View>}
      ListEmptyComponent={<View style={[s.card,{marginTop:12}]}>
        <Text style={s.text}>{status==="failed" ? "账单读取失败，已暂停写入，请重试。" :
          !ready ? "正在读取账单…" : filtered ? "没有符合条件的交易" : "还没有账单，记下第一笔收支吧。"}</Text>
        {status==="failed" && <Button text="重新读取" onPress={()=>setStatus("loading")} />}
        {ready && !filtered && <Text style={s.sub}>可手动记账或批量导入交易截图。账单收支不会改变资产快照。</Text>}
      </View>}
      renderItem={({item})=><Pressable style={s.row} onPress={()=>setPanel({kind:"editor",existing:true,
        draft:{...item,amount:item.amount.toFixed(2)}})}>
        <View style={s.icon}><Text style={s.buttonText}>{BILL_TRADE_TYPE_LABEL[item.tradeType].slice(0,2)}</Text></View>
        <View style={s.fill}>
          <Text numberOfLines={1} style={s.text}>{item.description || BILL_TRADE_TYPE_LABEL[item.tradeType]}</Text>
          <Text style={s.sub}>{item.date} {item.time} · {BILL_PLATFORM_LABEL[item.platform]}</Text>
        </View>
        <Text style={[s.value,s[item.type]]}>{item.type==="income" ? "+" : "−"}{money(item.amount)}</Text>
      </Pressable>} />
    {ready && <ActionToolbar actions={[
      { label: "＋ 记一笔", primary: true, onPress: add },
      { label: "截图导入", onPress: () => setPanel({ kind: "import" }) },
      { label: "筛选", onPress: () => setPanel({ kind: "filter" }) }
    ]} />}
    {panel?.kind==="filter" && <Filters initial={filter} apply={apply} close={close} />}
    {panel?.kind==="import" && <BatchImport engine={engine} entries={entries} busy={saving} close={close}
      save={rows=>void commit({add:rows})} />}
    {panel?.kind==="editor" && <Editor initial={panel.draft} batch={false} busy={saving} onClose={close}
      onRemove={panel.existing ? ()=>remove(panel.draft) : undefined}
      onSave={draft=>void commit(panel.existing ? {update:toEntry(draft)} : {add:[toEntry(draft)]})} />}
  </View>;
}
