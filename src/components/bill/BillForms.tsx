import { useMemo, useState, type ReactNode } from "react";
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, ScrollView,
  Text, TextInput, View } from "react-native";
import { usePalette } from "../../app/theme";
import { billStyles } from "./billStyles";
import { BILL_PLATFORM_LABEL, BILL_TRADE_TYPE_LABEL, draftError, emptyFilter, filterError, localDay,
  type BillPlatform, type BillTradeType, type Draft, type Filter } from "./model";

export function useStyles() {
  const theme = usePalette();
  return useMemo(() => billStyles(theme), [theme]);
}

export function Button({ text, onPress, active, disabled, fill, danger }: {
  text: string; onPress: () => void; active?: boolean; disabled?: boolean; fill?: boolean; danger?: boolean;
}) {
  const s = useStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({pressed}) => [s.button, fill && s.fill, active && s.active, (disabled || pressed) && s.disabled]}>
    <Text style={[s.buttonText, active && s.activeText, danger && s.danger]}>{text}</Text>
  </Pressable>;
}

export function Sheet({ title, children, onClose, footer, busy }: {
  title: string; children: ReactNode; onClose: () => void; footer?: ReactNode; busy?: boolean;
}) {
  const s = useStyles();
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.header}>
          <Text style={[s.title,s.fill]}>{title}</Text>
          <Button text="返回" onPress={onClose} disabled={busy} />
        </View>
        <View style={s.fill} pointerEvents={busy ? "none" : "auto"}>{children}</View>
        {footer && <View style={s.toolbar}>{footer}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

export function Field({ name, value, set, numeric, placeholder }: {
  name: string; value: string; set: (s: string) => void; numeric?: boolean; placeholder?: string;
}) {
  const s = useStyles();
  const theme = usePalette();
  return <View style={{gap: 5, flexGrow: 1, flexShrink: 1, minWidth: 110, minHeight: 70}}>
    <Text style={s.sub}>{name}</Text>
    <TextInput accessibilityLabel={name} value={value} onChangeText={set} keyboardType={numeric ? "decimal-pad" : "default"}
      placeholder={placeholder} style={s.field} placeholderTextColor={theme.muted} maxLength={numeric ? 16 : 120} />
  </View>;
}

export function Options<K extends string>({ name, options, selected, choose }: {
  name: string; options: Record<K,string>; selected: K[]; choose: (k: K) => void;
}) {
  const s = useStyles();
  return <View style={{gap: 7}}>
    <Text style={s.sub}>{name}</Text>
    <View style={s.chips}>{(Object.keys(options) as K[]).map(k =>
      <Button key={k} text={options[k]} active={selected.includes(k)} onPress={() => choose(k)} />)}</View>
  </View>;
}

const directions = { expense: "支出", income: "收入" };

export function Editor({ initial, onClose, onSave, onRemove, busy, batch }: {
  initial: Draft; onClose: () => void; onSave: (d: Draft) => void; onRemove?: () => void; busy: boolean; batch: boolean;
}) {
  const s = useStyles();
  const [d,set] = useState(initial);
  const patch = (fields: Partial<Draft>) => set(prev => ({ ...prev, ...fields }));
  const error = draftError(d);
  return <Sheet title={batch ? "核对交易" : onRemove ? "账单详情" : "记一笔"} busy={busy} onClose={onClose}
    footer={<>
      {onRemove && <Button text="删除" danger disabled={busy} onPress={onRemove} />}
      <Button text={busy ? "保存中…" : batch ? "确认此笔" : "保存账单"} active fill disabled={!!error || busy} onPress={() => onSave(d)} />
    </>}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <View style={s.card}>
        <Options name="收支方向" options={directions} selected={d.type ? [d.type] : []} choose={type => patch({type})} />
        <View><Field name="金额（元）" value={d.amount} set={amount => patch({amount})} numeric placeholder="0.00" /></View>
        <View><Field name="商户或备注" value={d.description} set={description => patch({description})} placeholder="选填" /></View>
        <View style={s.line}>
          <Field name="日期" value={d.date} set={date => patch({date})} placeholder="YYYY-MM-DD" />
          <Field name="时间（选填）" value={d.time ?? ""} set={time => patch({time})} placeholder="HH:mm" />
        </View>
        <View style={s.chips}><Button text="今天" onPress={() => patch({date: localDay()})} /></View>
        {error ? <Text style={s.warning}>{error}</Text> : null}
      </View>
      <View style={s.card}>
        <Options name="交易分类" options={BILL_TRADE_TYPE_LABEL} selected={[d.tradeType]} choose={(tradeType: BillTradeType) => patch({tradeType})} />
        <Options name="支付平台" options={BILL_PLATFORM_LABEL} selected={[d.platform]} choose={(platform: BillPlatform) => patch({platform})} />
        <View><Field name="交易编号（选填）" value={d.transactionId ?? ""} set={transactionId => patch({transactionId})} /></View>
        {d.imageUri && <Image source={{uri:d.imageUri}} style={s.preview} resizeMode="contain" />}
      </View>
    </ScrollView>
  </Sheet>;
}

function toggle<T>(values:T[], key:T) {
  return values.includes(key) ? values.filter(v => v !== key) : [...values,key];
}

export function Filters({ initial, apply, close }: { initial: Filter; apply: (f: Filter) => void; close: () => void }) {
  const s = useStyles();
  const [f,set] = useState(initial);
  const patch = (fields: Partial<Filter>) => set(prev => ({...prev,...fields}));
  const error = filterError(f);
  return <Sheet title="筛选账单" onClose={close} footer={<>
    <Button text="重置" onPress={() => set(emptyFilter)} />
    <Button text="应用筛选" active fill disabled={!!error} onPress={() => apply(f)} />
  </>}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <View style={s.card}>
        <View><Field name="关键词" value={f.search} set={search => patch({search})} placeholder="商户、备注、交易编号" /></View>
        <Options name="收支方向" options={{"": "全部", ...directions}} selected={[f.type]} choose={type => patch({type})} />
        <View style={s.line}>
          <Field name="开始日期" value={f.start} set={start => patch({start})} placeholder="YYYY-MM-DD" />
          <Field name="结束日期" value={f.end} set={end => patch({end})} placeholder="YYYY-MM-DD" />
        </View>
        <View style={s.line}>
          <Field name="最低金额" numeric value={f.min} set={min => patch({min})} placeholder="不限" />
          <Field name="最高金额" numeric value={f.max} set={max => patch({max})} placeholder="不限" />
        </View>
        {!!error && <Text style={s.warning}>{error}</Text>}
        <Options name="交易分类 · 可多选" options={BILL_TRADE_TYPE_LABEL} selected={f.categories}
          choose={key => patch({categories:toggle(f.categories,key)})} />
        <Options name="支付平台 · 可多选" options={BILL_PLATFORM_LABEL} selected={f.platforms}
          choose={key => patch({platforms:toggle(f.platforms,key)})} />
      </View>
    </ScrollView>
  </Sheet>;
}
