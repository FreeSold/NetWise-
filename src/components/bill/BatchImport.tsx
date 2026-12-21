import { useMemo, useState } from "react";
import { Alert, FlatList, Image, Pressable, ScrollView, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as Crypto from "expo-crypto";
import { engineNames, paddleAvailable, recognizeDocument, type Engine } from "../../ocr/ocrSpace";
import { Button, Editor, Field, Options, Sheet, useStyles } from "./BillForms";
import { BILL_PLATFORM_LABEL, BILL_TRADE_TYPE_LABEL, draftError, localDay, possibleDuplicate,
  toEntry, validDay, type BillEntry, type Draft } from "./model";
import { parseBillList } from "./billOcr";

type Candidate = { draft: Draft; source: number; selected: boolean };
type Source = { uri: string; text: string; status: string };

export function BatchImport({ engine: initial, entries, busy, close, save }: {
  engine: Engine; entries: BillEntry[]; busy: boolean; close: () => void; save: (rows: BillEntry[]) => void;
}) {
  const s = useStyles();
  const [engine,setEngine] = useState(initial);
  const [progress,setProgress] = useState("");
  const [sources,setSources] = useState<Source[]>([]);
  const [items,setItems] = useState<Candidate[]>([]);
  const [editing,setEditing] = useState<Draft>();
  const [preview,setPreview] = useState<number>();
  const [direction,setDirection] = useState<Draft["type"]>("");
  const [day,setDay] = useState("");
  const [platform,setPlatform] = useState<BillEntry["platform"]>();
  const selected = items.filter(i => i.selected);
  const invalid = selected.filter(i => draftError(i.draft));
  const duplicates = useMemo(() => {
    const ids = new Set<string>();
    const seen: Draft[] = [];
    for (const {draft} of items) {
      if (entries.some(e => possibleDuplicate(draft,e)) || seen.some(d => possibleDuplicate(draft,d))) ids.add(draft.id);
      seen.push(draft);
    }
    return ids;
  },[items,entries]);

  async function pick(files: boolean) {
    if (busy || progress) return;
    setProgress("选择截图…");
    try {
      const result = files ? await DocumentPicker.getDocumentAsync({
        type: "image/*", multiple: true, copyToCacheDirectory: true
      }) : await ImagePicker.launchImageLibraryAsync({
        mediaTypes:["images"], allowsMultipleSelection:true, selectionLimit:6, quality:1
      });
      if (result.canceled) return;
      if (result.assets.length > 6) return Alert.alert("一次最多选择 6 张截图");
      const next: Candidate[] = [];
      const photos: Source[] = [];
      const keys = new Set<string>();
      for (const {uri} of result.assets) {
        setProgress("正在识别第 " + (photos.length+1) + " / " + result.assets.length + " 张");
        try {
          const file = await FileSystem.getInfoAsync(uri,{md5:true});
          if (!file.exists || !file.md5) throw new Error("无法读取图片");
          if (keys.has(file.md5)) {
            photos.push({uri,text:"",status:"已跳过重复图片"});
            continue;
          }
          const {lines,text} = await recognizeDocument(uri,engine);
          keys.add(file.md5);
          const drafts = parseBillList(lines,file.md5);
          for (const draft of drafts) {
            draft.id = Crypto.randomUUID();
            const duplicate = entries.some(e => possibleDuplicate(draft,e)) ||
              next.some(other => possibleDuplicate(draft,other.draft));
            next.push({ draft, source:photos.length, selected:!duplicate });
          }
          photos.push({uri,text,status:drafts.length ? drafts.length+" 笔" : "未找到交易金额"});
        } catch {
          photos.push({uri,text:"",status:"识别失败，请换引擎或重新截取"});
        }
      }
      setItems(next);
      setSources(photos);
      setPreview(undefined);
      setPlatform(undefined);
      setDay("");
      setDirection("");
    } catch {
      Alert.alert("无法选择图片","请检查相册权限或改用文件导入。");
    } finally {
      setProgress("");
    }
  }

  function confirm() {
    if (!selected.length || invalid.length || busy) return;
    const rows = selected.map(i => toEntry(i.draft));
    const repeats = selected.filter(i => duplicates.has(i.draft.id)).length;
    const volume = (type: BillEntry["type"]) => (rows.reduce((v,e) =>
      v + (e.type === type ? Math.round(e.amount*100) : 0),0)/100).toFixed(2);
    Alert.alert("确认记入 " + rows.length + " 笔账单？",
      "收入 ¥" + volume("income") + "，支出 ¥" + volume("expense") +
      (repeats ? "\n其中 " + repeats + " 笔疑似重复，请再次核对。" : "") + "\n不会变动资产余额。",
      [{text:"返回核对",style:"cancel"},{text:"确认记账",onPress:()=>save(rows)}]);
  }

  function discard(action: () => void) {
    if (!items.length) return action();
    Alert.alert("放弃本次识别结果？","尚未提交的修改会丢失。",[
      {text:"继续核对",style:"cancel"},{text:"放弃",style:"destructive",onPress:action}
    ]);
  }

  if (editing) return <Editor initial={editing} batch busy={false} onClose={()=>setEditing(undefined)}
    onSave={draft=>{
      setItems(prev=>prev.map(i=>i.draft.id === draft.id ? {...i,draft:{...draft,hint:""},selected:true} : i));
      setEditing(undefined);
    }} />;

  return <Sheet title="批量导入账单" busy={busy || !!progress} onClose={()=>discard(close)}
    footer={items.length ? <>
      <Button text={selected.length ? "全不选" : "全选"} disabled={busy}
        onPress={()=>setItems(items.map(i=>({...i,selected:!selected.length})))} />
      <Button active fill disabled={busy || !!invalid.length || !selected.length} onPress={confirm}
        text={busy ? "保存中…" : invalid.length ? invalid.length+" 笔待补全" : "提交 "+selected.length+" 笔"} />
    </> : null}>
    <FlatList data={items} keyExtractor={i=>i.draft.id} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{padding:14,paddingBottom:28}}
      ListHeaderComponent={<View style={{gap:10}}>
        {!items.length && <View style={s.card}>
          <Text style={s.title}>导入交易列表</Text>
          <Text style={s.sub}>选择 1–6 张包含商户、时间和收支金额的截图。请核对每笔交易，提交前不会写入账单。</Text>
          {paddleAvailable && <Options name="本次识别引擎" options={engineNames} selected={[engine]} choose={setEngine} />}
          {progress ? <Text style={s.text}>{progress}</Text> : <View style={s.line}>
            <Button text="从相册选择" active fill onPress={()=>void pick(false)} />
            <Button text="选择文件" fill onPress={()=>void pick(true)} />
          </View>}
        </View>}
        {!!sources.length && <View style={s.card}>
          <View style={s.between}>
            <Text style={s.title}>{engineNames[engine]} · {items.length} 笔</Text>
            {!!items.length && <Button text="重新选择" onPress={()=>discard(()=>{setSources([]);setItems([]);setPreview(undefined);})} />}
          </View>
          <ScrollView horizontal>
            {sources.map((photo,index)=><Pressable key={index} style={{marginRight:14,maxWidth:125}}
              onPress={()=>setPreview(preview===index ? undefined : index)}>
              <Image source={{uri:photo.uri}} style={s.thumbnail} />
              <Text style={s.sub}>图 {index+1} · {photo.status}</Text>
            </Pressable>)}
          </ScrollView>
          <Text style={s.sub}>点缩略图核对原图及识别文字。保存时仅记录交易字段和去重标记。</Text>
          {preview != null && sources[preview] && <>
            <Image source={{uri:sources[preview].uri}} resizeMode="contain" style={s.preview} />
            <Text selectable style={s.sub}>{sources[preview].text}</Text>
          </>}
        </View>}
        {!!items.length && <View style={s.card}>
          <Text style={s.title}>批量补全</Text>
          <Text style={s.sub}>只补已选交易中缺失的日期、收支方向和“其他”平台。疑似重复项默认不选，点击交易可修改。</Text>
          <View style={s.line}>
            <Field name="缺失日期" value={day} set={setDay} placeholder="YYYY-MM-DD" />
            <Button text="今天" onPress={()=>setDay(localDay())} />
          </View>
          {items.some(i=>!i.draft.type) && <Options name="缺失的收支方向" options={{income:"收入",expense:"支出"}}
            selected={direction ? [direction] : []} choose={v=>setDirection(v===direction ? "" : v)} />}
          <Options name="支付平台" options={BILL_PLATFORM_LABEL} selected={platform ? [platform] : []}
            choose={v=>setPlatform(v===platform ? undefined : v)} />
          <Button text="补全已选交易" disabled={!selected.length || (!day && !platform && !direction) || (!!day && !validDay(day))}
            onPress={()=>setItems(items.map(i=>i.selected ? {...i,draft:{...i.draft,date:i.draft.date || day,type:i.draft.type || direction,
              platform:i.draft.platform==="other" && platform ? platform : i.draft.platform}} : i))} />
        </View>}
      </View>}
      renderItem={({item})=>{
        const d = item.draft;
        const warning = [draftError(d),d.hint,duplicates.has(d.id) ? "疑似重复" : ""].filter(Boolean).join(" · ");
        return <View style={s.row}>
          <Button text={item.selected ? "✓" : "○"} active={item.selected}
            onPress={()=>setItems(items.map(i=>i===item ? {...i,selected:!i.selected} : i))} />
          <Pressable style={s.fill} onPress={()=>setEditing(d)}>
            <View style={s.between}>
              <Text numberOfLines={1} style={[s.text,s.fill]}>{d.description || BILL_TRADE_TYPE_LABEL[d.tradeType]}</Text>
              <Text style={[s.value,d.type ? s[d.type] : s.text]}>{d.type==="expense" ? "−" : d.type==="income" ? "+" : "?"}{d.amount}</Text>
            </View>
            <Text style={s.sub}>图 {item.source+1} · {d.date || "日期待补"} {d.time} · {BILL_PLATFORM_LABEL[d.platform]}</Text>
            {!!warning && <Text style={s.warning}>{warning}</Text>}
          </Pressable>
        </View>;
      }} />
  </Sheet>;
}
