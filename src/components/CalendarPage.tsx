import {EventEditor} from "./EventEditor";
import {occurs} from "./TodayMessages";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import * as Calendar from "expo-calendar";
import { usePalette } from "../app/theme";

import { Button, Field, Sheet, useStyles } from "./bill/BillForms";
import { deletePlannerTask, queryPlannerTasks, savePlannerTask, type PlannerTask } from "../storage/calendarTasksDb";

type SystemEvent = Calendar.Event;
type Draft = { title: string; time: string; notes: string };

const pad = (n: number) => String(n).padStart(2, "0");
function dateKey(date: Date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
function parseDate(key: string) { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); }
import { useRef } from "react";
import { PanResponder, useWindowDimensions } from "react-native";
const { Solar, HolidayUtil } = require("lunar-javascript");
function shiftMonth(date: Date, amount: number) { return new Date(date.getFullYear(), date.getMonth() + amount, 1); }
function timeLabel(value: string | Date, allDay: boolean) {
  if (allDay) return "全天";
  const date = value instanceof Date ? value : new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CalendarPage({ top, changed }: { top: number; changed:()=>void }) {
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
  const dayEvents = events.filter(event => occurs(event,selected));
  const eventDates = new Set(grid.filter(key=>key && events.some(e=>occurs(e,key))));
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
      if (granted) {await loadEvents(month);changed();}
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

        const next: PlannerTask = { id: editing?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, title,
          date: selected, time: draft.time || undefined, notes: draft.notes.trim(), done: editing?.done ?? false, createdAt: editing?.createdAt ?? Date.now() };
        setTasks(await savePlannerTask(next));
      changed();
      setKind(null);
    } catch (error) { Alert.alert("保存失败", error instanceof Error ? error.message : "请稍后重试。"); }
    finally { setBusy(false); }
  }

  async function toggle(task: PlannerTask) {
    try { setTasks(await savePlannerTask({ ...task, done: !task.done })); changed(); }
    catch { Alert.alert("保存失败", "待办状态没有改变，请重试。"); }
  }

  async function openEvent(event: SystemEvent) {
    try { await Calendar.openEventInCalendarAsync({ id: event.id }); }
    catch { Alert.alert("无法打开", "系统日历没有打开这个日程。"); }
  }

  const dark = theme.page === "#111922";
  const ink = dark ? theme.ink : "#101010", muted = dark ? theme.muted : "#666666";
  const card = dark ? theme.card : "#fff", blue = dark ? "#75adff" : "#3983f5";
  const today = dateKey(new Date());
  const delta = Math.round((Date.parse(selected) - Date.parse(today)) / 86400000);
  const scroll = useRef<ScrollView>(null);
  const {width,height} = useWindowDimensions();
  const row = Math.max(54, Math.min(width * .193, (height * .66 - 151) / (grid.length / 7)));
  const days = useMemo(() => grid.map((_, i) => {
    const date = new Date(month.getFullYear(), month.getMonth(), i + 1 - (month.getDay()+6)%7);
    const y=date.getFullYear(), m=date.getMonth()+1, d=date.getDate();
    const solar=Solar.fromYmd(y,m,d), lunar=solar.getLunar();
    const holiday=HolidayUtil.getHoliday(y,m,d);
    const label=solar.getFestivals()[0] || lunar.getFestivals()[0] || lunar.getJieQi() ||
      (lunar.getDay()===1 ? lunar.getMonthInChinese()+"月" : lunar.getDayInChinese());
    return {key:dateKey(date), date, label:label.replace("元旦节","元旦"), badge:holiday ? holiday.isWork() ? "班":"休":""};
  }),[grid,month]);
  function choose(date:Date) {
    setSelected(dateKey(date));
    if(date.getMonth()!==month.getMonth() || date.getFullYear()!==month.getFullYear())
      setMonth(new Date(date.getFullYear(),date.getMonth(),1));
  }
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dx)>12 && Math.abs(g.dx)>Math.abs(g.dy)*2,
    onPanResponderRelease:(_,g)=>{if(Math.abs(g.dx)>35) navigateMonth(g.dx<0?1:-1);}
  });
  function add() {
    Alert.alert("新建",selected,[{text:"待办",onPress:()=>openCreate("todo")},{text:"日程",onPress:()=>openCreate("event")},{text:"取消",style:"cancel"}]);
  }
  const tile = {backgroundColor:card,borderRadius:19,marginHorizontal:13,marginTop:12,padding:16,
    paddingRight:74,flexDirection:"row" as const,gap:11,alignItems:"flex-start" as const};
  return <View style={{flex:1,paddingTop:top,backgroundColor:card}}>
    <ScrollView ref={scroll} style={{backgroundColor:dark?theme.page:"#f7f7f7"}} contentContainerStyle={{paddingBottom:90}}>
      <View {...swipe.panHandlers} style={{backgroundColor:card,borderBottomLeftRadius:20,borderBottomRightRadius:20,paddingHorizontal:7}}>
        <View style={{flexDirection:"row",justifyContent:"flex-end",height:46,paddingRight:8}}>
          <Pressable accessibilityLabel="新建" onPress={add} style={{width:50,alignItems:"center",justifyContent:"center"}}>
            {[0,90].map(angle=><View key={angle} style={{position:"absolute",width:22,height:2,backgroundColor:ink,transform:[{rotate:angle+"deg"}]}}/>)}
          </Pressable>
          <Pressable accessibilityLabel="更多" style={{width:44,alignItems:"center",justifyContent:"center",gap:5}}
            onPress={()=>Alert.alert("日历选项",permission?"手机日历已连接":"尚未连接手机日历",[
              {text:"上个月",onPress:()=>navigateMonth(-1)},{text:"下个月",onPress:()=>navigateMonth(1)},
              {text:permission?"刷新日程":"连接手机日历",onPress:()=>void connectCalendar()}])}>
            {[1,2,3].map(i=><View key={i} style={{height:3.5,width:3.5,borderRadius:2,backgroundColor:ink}}/>)}
          </Pressable>
        </View>
        <View style={{flexDirection:"row",alignItems:"baseline",gap:8,paddingLeft:16,height:58}}>
          <Text style={{fontSize:34,fontWeight:"600",color:ink}}>{month.getFullYear()} / {month.getMonth()+1}</Text>
          <Text style={{fontSize:14,color:muted,fontWeight:"500"}}>{delta?Math.abs(delta)+(delta>0?"天后":"天前"):"今天"}</Text>
        </View>
        <View style={{flexDirection:"row",height:30}}>{Array.from("一二三四五六日").map(x=>
          <Text key={x} style={{flex:1,textAlign:"center",color:ink,fontSize:13}}>{x}</Text>)}</View>
        {Array.from({length:days.length/7},(_,week)=><View key={week} style={{flexDirection:"row",height:row}}>
          {days.slice(week*7,week*7+7).map(({key,date,label,badge},i)=>{
            const active=selected===key, rest=badge==="休", outside=date.getMonth()!==month.getMonth();
            return <Pressable key={key} accessibilityLabel={key+" "+label+badge} accessibilityState={{selected:active}}
              onPress={()=>choose(date)} style={{flex:1,opacity:outside?.24:1}}>
              <View style={{height:Math.min(row-1,width*.136),marginHorizontal:1,alignItems:"center",justifyContent:"center",
                borderRadius:11,borderWidth:1.5,borderColor:active?blue:"transparent",
                backgroundColor:rest||active?blue+"12":badge?muted+"10":"transparent"}}>
                <Text style={{color:active||rest||(!badge&&i>=5)||key===today?blue:ink,fontSize:21,lineHeight:25}}>{date.getDate()}</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={{color:muted,fontSize:11.5,lineHeight:15}}>{label}</Text>
                {!!badge&&<Text style={{position:"absolute",top:1,right:1,color:"white",backgroundColor:rest?blue:"#ee7e20",fontSize:9,width:13,lineHeight:13,textAlign:"center",borderRadius:7,overflow:"hidden"}}>{badge}</Text>}
                <View style={{position:"absolute",bottom:1,flexDirection:"row",gap:2}}>
                  {[taskDates.has(key)?"#f59d14":"",eventDates.has(key)?blue:""].map(c=>c?<View key={c} style={{backgroundColor:c,width:4,height:4,borderRadius:2}}/>:null)}
                </View>
              </View>
            </Pressable>;
          })}
        </View>)}
        <View style={{alignSelf:"center",backgroundColor:muted+"26",width:38,height:4,borderRadius:3,marginBottom:12}}/>
      </View>
      {dayTasks.map(task=><View key={task.id} style={tile}>
        <Pressable accessibilityLabel="切换完成状态" hitSlop={10} onPress={()=>void toggle(task)}>
          <Text style={{color:"#f59d14"}}>{task.done?"✓":"●"}</Text>
        </Pressable>
        <Pressable style={s.fill} onPress={()=>openCreate("todo",task)}>
          <Text style={[s.title,{color:ink,textDecorationLine:task.done?"line-through":"none"}]}>{task.title}</Text>
          <Text style={s.sub}>{[task.done?"已完成":"待办",task.time,task.notes].filter(Boolean).join(" | ")}</Text>
        </Pressable>
      </View>)}
      {dayEvents.map(event=><Pressable key={event.id+String(event.startDate)} style={tile} onPress={()=>void openEvent(event)}>
        <Text style={{color:blue}}>●</Text>
        <View style={s.fill}><Text style={[s.title,{color:ink}]}>{event.title}</Text>
          <Text style={s.text}>{event.allDay?"全天":timeLabel(event.startDate,false)+"–"+timeLabel(event.endDate,false)}</Text>
        </View>
      </Pressable>)}
      {!dayTasks.length&&!dayEvents.length&&<Pressable style={tile} onPress={add}>
        <View><Text style={[s.title,{color:ink}]}>暂无安排</Text><Text style={s.sub}>添加待办或日程</Text></View>
      </Pressable>}
    </ScrollView>
    <Pressable accessibilityLabel="回到今天" onPress={()=>{choose(new Date());scroll.current?.scrollTo({y:0});}}
      style={{position:"absolute",right:28,bottom:36,width:56,height:56,borderRadius:28,backgroundColor:blue,elevation:4,justifyContent:"center",alignItems:"center"}}>
      <Text style={{fontSize:23,color:"#fff"}}>今</Text>
    </Pressable>


    {kind==="event"&&<EventEditor date={parseDate(selected)} close={()=>setKind(null)} saved={d=>{setKind(null);choose(d);changed();void loadEvents(d).catch(()=>Alert.alert("日程已保存，请刷新日历"));}}/>}
    {kind==="todo" && <Sheet title={editing ? "编辑待办" : "新建待办"} onClose={() => setKind(null)} busy={busy}
      footer={<Button text={busy ? "保存中…" : "保存"} active fill disabled={busy || !draft.title.trim()} onPress={() => void save()} />}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <View style={s.card}>
          <Text style={s.sub}>日期：{selected}</Text>
          {editing && <Button danger text="删除待办" onPress={()=>Alert.alert("删除待办？",editing.title,[{text:"取消"},{text:"删除",style:"destructive",onPress:()=>void deletePlannerTask(editing.id).then(rows=>{setTasks(rows);changed();setKind(null);}).catch(()=>Alert.alert("删除失败"))}])}/>}
          <View><Field name="标题" value={draft.title} set={title => setDraft(prev => ({ ...prev, title }))} placeholder={kind === "todo" ? "例如：缴纳电费" : "例如：家庭会议"} /></View>
          <View><Field name="时间（选填）" value={draft.time} set={time => setDraft(prev => ({ ...prev, time }))} placeholder="HH:mm，例如 09:30" /></View>
          <View><Field name="备注（选填）" value={draft.notes} set={notes => setDraft(prev => ({ ...prev, notes }))} placeholder="添加说明" /></View>

        </View>
      </ScrollView>
    </Sheet>}
  </View>;
}
