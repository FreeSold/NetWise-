import {useEffect,useState} from "react";
import {Alert,Modal,Platform,Pressable,ScrollView,Switch,Text,TextInput,View,SafeAreaView} from "react-native";
import * as C from "expo-calendar";
import {usePalette} from "../app/theme";
import Svg,{Path} from "react-native-svg";
import {localKey} from "./TodayMessages";

const kinds=["日程","生日","纪念日","倒数日"];
const icons=["M4 3H20V21H4Z M7 8H8 M11 8H17 M7 13H8 M11 13H17","M2 20H22 M4 19V10H20V19 M12 10V5 M12 3L13 1 M4 14L8 16L12 14L16 16L20 14","M5 21V3H19V21L12 16Z","M5 2H19Q19 9 12 12Q5 15 5 22H19Q19 15 12 12Q5 9 5 2"];
const repeats=["永不","每天","每周","每月","每年"], reminders=["不提醒","开始时","提前 15 分钟","提前 1 小时","提前 1 天"];
const pad=(n:number)=>String(n).padStart(2,"0");
const range=(n:number,start=0)=>Array.from({length:n},(_,i)=>String(i+start));
export function EventEditor({date,close,saved}:{date:Date;close:()=>void;saved:(d:Date)=>void}){
  const t=usePalette(),dark=t.page==="#111922",bg=dark?t.page:"#f7f7f7",card=dark?t.card:"#fff",ink=dark?t.ink:"#111",gray=dark?t.muted:"#888",blue="#3983f5";
  const [kind,type]=useState(0),[title,name]=useState(""),[notes,note]=useState("");
  const [all,toggle]=useState(false),[repeat,cycle]=useState(0),[alarm,remind]=useState(1);
  const [start,begin]=useState(()=>{const d=new Date(date);const now=new Date();d.setHours(now.getHours(),now.getMinutes()<30?30:60,0,0);return d;});
  const [end,finish]=useState(new Date(+start+3600000));
  const [accounts,list]=useState<C.Calendar[]>([]),[account,pick]=useState(0),[busy,lock]=useState(false);
  const [menu,options]=useState<{label:string;values:string[];select:(i:number)=>void}>();
  const [editing,edit]=useState<number>();
  async function connect(request:boolean){
    const p=await (request?C.requestCalendarPermissionsAsync():C.getCalendarPermissionsAsync());
    if(!p.granted){if(request)Alert.alert("请在系统设置中允许访问日历");return;}
    const calendars=(await C.getCalendarsAsync(C.EntityTypes.EVENT)).filter(c=>c.allowsModifications).sort((a,b)=>Number(!!b.isPrimary)-Number(!!a.isPrimary));
    list(calendars);pick(0);
    if(request&&!calendars.length){
      if(Platform.OS!=="android") Alert.alert("请先在手机日历添加可写账户");
      else Alert.alert("没有可写日历","可在系统日历中创建 NetWise 本机日历。创建后请再点右上角保存。",[
        {text:"取消"},{text:"创建本机日历",onPress:async()=>{
          try{
            await C.createCalendarAsync({title:"NetWise",name:"NetWise",color:blue,
              source:{name:"NetWise",type:"LOCAL",isLocalAccount:true},ownerAccount:"NetWise",
              accessLevel:C.CalendarAccessLevel.OWNER,isVisible:true,isSynced:true,entityType:C.EntityTypes.EVENT});
            await connect(false);
          }catch{Alert.alert("创建失败","请在手机日历中添加账户");}
        }}
      ]);
    }
    return calendars[0];
  }
  useEffect(()=>{connect(false).catch(()=>list([]));},[]);
  async function save(){
    if(!title.trim())return Alert.alert("请输入标题");
    const day=(d:Date,n=0)=>Platform.OS==="android"?new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()+n)):new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
    const startDate=all?day(start):start,endDate=all?day(end,1):end;
    if(endDate<=startDate)return Alert.alert("结束时间须晚于开始时间");
    lock(true);
    try{
      const target=accounts[account]||await connect(true);
      if(!target)return;
      const frequency=[C.Frequency.DAILY,C.Frequency.WEEKLY,C.Frequency.MONTHLY,C.Frequency.YEARLY][repeat-1];
      await C.createEventAsync(target.id,{title:(kind?kinds[kind]+" · ":"")+title.trim(),notes,allDay:all,startDate,endDate,
        timeZone:all&&Platform.OS==="android"?"UTC":Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...(frequency?{recurrenceRule:{frequency,interval:1}}:{}),alarms:alarm?[{relativeOffset:[0,0,-15,-60,-1440][alarm]}]:[]});
      saved(start);
    }catch{Alert.alert("保存失败","请检查日历账户和权限");}finally{lock(false);}
  }
  const box={backgroundColor:card,borderRadius:17,paddingHorizontal:17};
  const line={flexDirection:"row" as const,alignItems:"center" as const,minHeight:57,gap:10};
  const labelStyle={fontSize:17,color:ink,fontWeight:"500" as const};
  function row(label:string,value:string,press?:()=>void){
    return <Pressable disabled={!press} style={line} onPress={press}><Text style={labelStyle}>{label}</Text>
      <Text style={{flex:1,textAlign:"right",fontSize:15,color:gray}}>{value}</Text>{press&&<Text style={{color:gray,fontSize:22}}>›</Text>}</Pressable>;
  }
  function when(d:Date,i:number){
    const fields=[d.getFullYear(),d.getMonth()+1,d.getDate(),d.getHours(),d.getMinutes()];
    return <View>{row(i?"结束时间":"开始时间",fields[0]+"年"+fields[1]+"月"+fields[2]+"日 周"+"日一二三四五六"[d.getDay()]+(all?"":"\n"+pad(fields[3])+":"+pad(fields[4])),()=>edit(editing===i?undefined:i))}
      {editing===i&&<View style={line}>{fields.slice(0,all?3:5).map((v,j)=><Pressable key={j} style={{flex:j?1:1.6}} onPress={()=>{
        const values=[range(151,1900),range(12,1),range(new Date(fields[0],fields[1],0).getDate(),1),range(24),range(60)][j];
        options({label:"年月日时分"[j],values,select:k=>{
          fields[j]=Number(values[k]);
          const [y,m,day,h,min]=fields;
          const next=new Date(y,m-1,Math.min(day,new Date(y,m,0).getDate()),h,min);
          if(i)finish(next);else{begin(next);finish(new Date(+next+Math.max(0,+end-+start)));}
        }});
      }}><Text style={{color:blue,textAlign:"center",fontSize:14}}>{pad(v)}{"年月日时分"[j]}</Text></Pressable>)}</View>}
    </View>;
  }
  return <Modal animationType="slide" onRequestClose={()=>{if(!busy)menu?options(undefined):close();}}>
    <SafeAreaView style={{flex:1,backgroundColor:bg}} pointerEvents={busy?"none":"auto"}>
      <View style={[line,{justifyContent:"space-between",paddingHorizontal:26}]}>
        <Pressable accessibilityLabel="取消" hitSlop={10} onPress={close}><Text style={{fontSize:33,color:ink}}>×</Text></Pressable>
        <Pressable accessibilityLabel="保存" hitSlop={10} onPress={save}><Text style={{fontSize:28,color:ink}}>{busy?"…":"✓"}</Text></Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:13,gap:13,paddingBottom:60}}>
        <Text style={{fontSize:31,fontWeight:"600",marginLeft:15,color:ink}}>创建{kinds[kind]}</Text>
        <View style={[line,{marginVertical:5}]}>{kinds.map((x,i)=>{
          const color=kind===i?blue:gray;
          return <Pressable key={x} style={{flex:1,alignItems:"center",gap:7}} onPress={()=>{
            type(i);cycle(i===1||i===2?4:0);toggle(i!==0);edit(undefined);
            if(i)finish(new Date(+start));
            else finish(new Date(+start+3600000));
          }}><Svg width={24} height={24}><Path d={icons[i]} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round"/></Svg>
          <Text style={{fontSize:15,color}}>{x}</Text></Pressable>;
        })}</View>
        <TextInput style={[box,labelStyle,{minHeight:57}]} placeholderTextColor="#aaa" placeholder={"请输入"+kinds[kind]+"标题"} value={title} onChangeText={name}/>
        <View style={box}><View style={[line,{justifyContent:"space-between"}]}><Text style={labelStyle}>全天事件</Text>
          <Switch value={all} onValueChange={v=>{toggle(v);if(v)finish(new Date(+start));else if(end<=start)finish(new Date(+start+3600000));}}/></View>
          {when(start,0)}{when(end,1)}</View>
        <View style={box}>{row("重复",repeats[repeat],()=>options({label:"重复",values:repeats,select:cycle}))}</View>
        <View style={box}>{row("提醒",reminders[alarm],()=>options({label:"提醒",values:reminders,select:remind}))}</View>
        <TextInput multiline style={[box,{minHeight:57,color:ink,fontSize:17}]} placeholderTextColor="#aaa" placeholder="请输入备注" value={notes} onChangeText={note}/>
        <View style={box}>{row("日历账户",accounts[account]?.title||"连接手机日历",()=>accounts.length?options({label:"日历账户",values:accounts.map(c=>c.title),select:pick}):void connect(true).catch(()=>Alert.alert("连接失败")))}
          {row("时区",Intl.DateTimeFormat().resolvedOptions().timeZone||"跟随手机")}</View>
      </ScrollView>
      {menu&&<Modal transparent onRequestClose={()=>options(undefined)}>
        <Pressable style={{flex:1,backgroundColor:"#0005",justifyContent:"flex-end"}} onPress={()=>options(undefined)}>
          <View style={[box,{maxHeight:"65%"}]}><Text style={[labelStyle,{paddingVertical:16}]}>{menu.label}</Text>
            <ScrollView>{menu.values.map((x,i)=><Pressable key={i} onPress={()=>{menu.select(i);options(undefined);}}>
              <Text style={{color:ink,fontSize:17,paddingVertical:14,textAlign:"center"}}>{x}</Text>
            </Pressable>)}</ScrollView>
          </View>
        </Pressable>
      </Modal>}
    </SafeAreaView>
  </Modal>;
}
