import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import * as Calendar from "expo-calendar";
import { usePalette } from "../app/theme";
import { ActionToolbar } from "./ActionToolbar";
import { Button, Field, Sheet, useStyles } from "./bill/BillForms";
import { deletePlannerTask, queryPlannerTasks, savePlannerTask, type PlannerTask } from "../storage/calendarTasksDb";

type SystemEvent = Calendar.Event;
type Draft = { title: string; time: string; notes: string };

const pad = (n: number) => String(n).padStart(2, "0");
function dateKey(date: Date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
function parseDate(key: string) { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); }
function monthLabel(date: Date) { return `${date.getFullYear()}年${date.getMonth() + 1}月`; }
function shiftMonth(date: Date, amount: number) { return new Date(date.getFullYear(), date.getMonth() + amount, 1); }
function timeLabel(value: string | Date, allDay: boolean) {
  if (allDay) return "全天";
  const date = value instanceof Date ? value : new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CalendarPage({ top }: { top: number }) {
  const theme = usePalette();
  const s = useStyles();
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(() => dateKey(new Date()));
  const [permission, setPermission] = useState(false);
  const [events, setEvents] = useState<SystemEvent[]>([]);
  const [tasks, setTasks] = useState<PlannerTask[]>([]);
  const [kind, setKind] = useState<"todo" | "event" | null>(null);
  const [editing, setEditing] = useState<PlannerTask | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: "", time: "", notes: "" });
  const [busy, setBusy] = useState(false);

  const loadEvents = useCallback(async (m: Date) => {
    const status = await Calendar.getCalendarPermissionsAsync();
    const granted = status.granted || status.status === "granted";
    setPermission(granted);
    if (!granted) { setEvents([]); return; }
    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const start = new Date(m.getFullYear(), m.getMonth(), 1);
    const end = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    const rows = await Calendar.getEventsAsync(calendars.map(item => item.id), start, end);
    setEvents(rows.sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()));
  }, []);

  useEffect(() => {
    queryPlannerTasks().then(setTasks).catch(() => Alert.alert("读取失败", "待办数据暂时无法读取。"));
    loadEvents(month).catch(() => setEvents([]));
  }, [loadEvents, month]);

  const grid = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
      const day = index - offset + 1;
      return day < 1 || day > count ? null : dateKey(new Date(month.getFullYear(), month.getMonth(), day));
    });
  }, [month]);
  const dayTasks = tasks.filter(task => task.date === selected).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const dayEvents = events.filter(event => dateKey(new Date(event.startDate)) === selected);
  const eventDates = new Set(events.map(event => dateKey(new Date(event.startDate))));
  const taskDates = new Set(tasks.filter(task => !task.done).map(task => task.date));

  function navigateMonth(amount: number) {
    const next = shiftMonth(month, amount);
    const day = Math.min(Number(selected.slice(-2)), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate());
    setMonth(next);
    setSelected(dateKey(new Date(next.getFullYear(), next.getMonth(), day)));
  }

  async function connectCalendar() {
    try {
      const result = await Calendar.requestCalendarPermissionsAsync();
      const granted = result.granted || result.status === "granted";
      setPermission(granted);
      if (granted) await loadEvents(month);
      else Alert.alert("未连接手机日历", "你仍可使用 NetWise 待办；允许访问后才能同步查看和添加手机日程。");
    } catch { Alert.alert("连接失败", "无法访问手机日历，请检查系统权限设置。"); }
  }

  function openCreate(nextKind: "todo" | "event", task?: PlannerTask) {
    setEditing(task ?? null);
    setDraft(task ? { title: task.title, time: task.time ?? "", notes: task.notes } : { title: "", time: "", notes: "" });
    setKind(nextKind);
  }

  async function save() {
    const title = draft.title.trim();
    if (!title) return Alert.alert("请填写标题");
    if (draft.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) return Alert.alert("时间格式", "请使用 24 小时制，例如 09:30。");
    setBusy(true);
    try {
      if (kind === "todo") {
        const next: PlannerTask = { id: editing?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, title,
          date: selected, time: draft.time || undefined, notes: draft.notes.trim(), done: editing?.done ?? false, createdAt: editing?.createdAt ?? Date.now() };
        setTasks(await savePlannerTask(next));
      } else {
        const status = await Calendar.getCalendarPermissionsAsync();
        if (!(status.granted || status.status === "granted")) {
          const requested = await Calendar.requestCalendarPermissionsAsync();
          if (!(requested.granted || requested.status === "granted")) throw new Error("需要手机日历权限才能保存日程。");
        }
        const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
        const target = calendars.find(item => item.allowsModifications && item.isPrimary) ?? calendars.find(item => item.allowsModifications);
        if (!target) throw new Error("手机上没有可写入的日历账户，请先在系统日历中添加账户。");
        const start = parseDate(selected);
        const end = new Date(start);
        const allDay = !draft.time;
        if (!allDay) {
          const [hour, minute] = draft.time.split(":").map(Number);
          start.setHours(hour, minute, 0, 0);
          end.setTime(start.getTime() + 60 * 60 * 1000);
        } else end.setDate(end.getDate() + 1);
        await Calendar.createEventAsync(target.id, { title, notes: draft.notes.trim(), startDate: start, endDate: end, allDay, alarms: allDay ? [] : [{ relativeOffset: -15 }] });
        await loadEvents(month);
      }
      setKind(null);
    } catch (error) { Alert.alert("保存失败", error instanceof Error ? error.message : "请稍后重试。"); }
    finally { setBusy(false); }
  }

  async function toggle(task: PlannerTask) {
    try { setTasks(await savePlannerTask({ ...task, done: !task.done })); }
    catch { Alert.alert("保存失败", "待办状态没有改变，请重试。"); }
  }

  async function openEvent(event: SystemEvent) {
    try { await Calendar.openEventInCalendarAsync({ id: event.id }); }
    catch { Alert.alert("无法打开", "系统日历没有打开这个日程。"); }
  }

  return <View style={{ flex: 1, paddingTop: top, backgroundColor: theme.page }}>
    <ScrollView contentContainerStyle={{ padding: 14, paddingTop: 16, paddingBottom: 18, gap: 12 }}>
      <View style={s.card}>
        <View style={s.between}>
          <Text style={s.title}>日历</Text>
          <View style={s.line}>
            <Button text="‹" onPress={() => navigateMonth(-1)} />
            <Text style={[s.text, { fontWeight: "700", minWidth: 82, textAlign: "center" }]}>{monthLabel(month)}</Text>
            <Button text="›" onPress={() => navigateMonth(1)} />
          </View>
        </View>
        <View style={{ flexDirection: "row" }}>{["一", "二", "三", "四", "五", "六", "日"].map(label =>
          <Text key={label} style={{ flex: 1, textAlign: "center", color: theme.muted, paddingVertical: 6 }}>{label}</Text>)}</View>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {grid.map((key, index) => key ? <Pressable key={key} onPress={() => setSelected(key)} style={{ width: "14.2857%", height: 45, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: selected === key ? theme.button : "transparent" }}>
              <Text style={{ color: selected === key ? "#fff" : theme.ink, fontWeight: key === dateKey(new Date()) ? "700" : "400" }}>{Number(key.slice(-2))}</Text>
            </View>
            {(eventDates.has(key) || taskDates.has(key)) && <View style={{ position: "absolute", bottom: 1, width: 5, height: 5, borderRadius: 3, backgroundColor: eventDates.has(key) ? theme.accent : theme.button }} />}
          </Pressable> : <View key={`empty-${index}`} style={{ width: "14.2857%", height: 45 }} />)}
        </View>
        <View style={s.between}>
          <Text style={s.sub}>{permission ? "手机日历已连接" : "待办可直接使用，连接手机日历可同步查看日程"}</Text>
          {!permission && <Button text="连接手机日历" onPress={() => void connectCalendar()} />}
        </View>
      </View>

      <View style={s.card}>
        <Text style={s.title}>{selected} · 待办</Text>
        {dayTasks.length ? dayTasks.map(task => <View key={task.id} style={[s.between, { paddingVertical: 5 }]}>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: task.done }} onPress={() => void toggle(task)} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 1, borderColor: theme.line, backgroundColor: task.done ? theme.button : theme.card, alignItems: "center", justifyContent: "center" }}>
              {task.done && <Text style={{ color: "#fff", fontSize: 14 }}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}><Text style={[s.text, task.done && { textDecorationLine: "line-through", color: theme.muted }]}>{task.title}</Text>{task.time ? <Text style={s.sub}>{task.time}</Text> : null}</View>
          </Pressable>
          <Button text="编辑" onPress={() => openCreate("todo", task)} />
          <Button text="删除" onPress={() => Alert.alert("删除待办？", task.title, [{ text: "取消" }, { text: "删除", style: "destructive", onPress: () => void deletePlannerTask(task.id).then(setTasks).catch(() => Alert.alert("删除失败")) }])} />
        </View>) : <Text style={s.sub}>这一天还没有待办。</Text>}
      </View>

      <View style={s.card}>
        <Text style={s.title}>手机日程</Text>
        {!permission ? <Text style={s.sub}>连接手机日历后，这里会显示手机上已有的日程。</Text> : dayEvents.length ? dayEvents.map(event =>
          <Pressable key={event.id} onPress={() => void openEvent(event)} style={[s.between, { paddingVertical: 6 }]}>
            <Text style={[s.text, { flex: 1 }]}>{event.title}</Text>
            <Text style={s.sub}>{timeLabel(event.startDate, event.allDay)}　›</Text>
          </Pressable>) : <Text style={s.sub}>这一天没有手机日程。</Text>}
      </View>
    </ScrollView>

    <ActionToolbar actions={[{ label: "新建待办", primary: true, onPress: () => openCreate("todo") }, { label: "新建日程", onPress: () => openCreate("event") }]} />
    {kind && <Sheet title={kind === "todo" ? editing ? "编辑待办" : "新建待办" : "新建手机日程"} onClose={() => setKind(null)} busy={busy}
      footer={<Button text={busy ? "保存中…" : "保存"} active fill disabled={busy || !draft.title.trim()} onPress={() => void save()} />}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <View style={s.card}>
          <Text style={s.sub}>日期：{selected}</Text>
          <View><Field name="标题" value={draft.title} set={title => setDraft(prev => ({ ...prev, title }))} placeholder={kind === "todo" ? "例如：缴纳电费" : "例如：家庭会议"} /></View>
          <View><Field name={kind === "event" ? "开始时间（留空为全天）" : "提醒时间（选填）"} value={draft.time} set={time => setDraft(prev => ({ ...prev, time }))} placeholder="HH:mm，例如 09:30" /></View>
          <View><Field name="备注（选填）" value={draft.notes} set={notes => setDraft(prev => ({ ...prev, notes }))} placeholder="添加说明" /></View>
          {kind === "event" && <Text style={s.sub}>日程会保存到手机系统日历，默认提醒提前 15 分钟。</Text>}
        </View>
      </ScrollView>
    </Sheet>}
  </View>;
}
