import {useEffect,useState} from "react";
import {AppState,Pressable,View,Text,Platform} from "react-native";
import Svg,{Path} from "react-native-svg";
import * as Calendar from "expo-calendar";
import {queryPlannerTasks} from "../storage/calendarTasksDb";
import {usePalette} from "../app/theme";
import {Sheet} from "./bill/BillForms";
import {ScrollView} from "react-native";

export function localKey(d:Date){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
export function occurs(e:Calendar.Event,key:string){
  const start=new Date(e.startDate), end=new Date(e.endDate);
  const day=(d:Date)=>e.allDay&&Platform.OS==="android"?d.toISOString().slice(0,10):localKey(d);
  return day(start)<=key && day(new Date(Math.max(+start,+end-1)))>=key;
}
export function TodayMessages({top,page,revision}:{top:number;page:string;revision:number}){
  const t=usePalette();
  const [open,show]=useState(false);
  const [items,set]=useState<string[]>([]);
  const [notice,info]=useState("");
  useEffect(()=>{
    let seq=0;
    async function load(){
      const id=++seq, now=new Date(), key=localKey(now);
      const rows:string[]=[], messages:string[]=[];
      try{
        const tasks=await queryPlannerTasks();
        for(const x of tasks.filter(x=>!x.done&&x.date===key).sort((a,b)=>(a.time||"").localeCompare(b.time||"")))
          rows.push("待办   "+(x.time||"全天")+"\n"+x.title);
      }catch{messages.push("待办读取失败");}
      try{
        if((await Calendar.getCalendarPermissionsAsync()).granted){
          const ids=(await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map(c=>c.id);
          const from=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
          const events=ids.length?await Calendar.getEventsAsync(ids,from,new Date(+from+4*86400000)):[];
          const time=(d:Date)=>d.toTimeString().slice(0,5);
          for(const e of events.filter(e=>occurs(e,key)).sort((a,b)=>+new Date(a.startDate)-+new Date(b.startDate))){
            const start=new Date(e.startDate),end=new Date(e.endDate);
            rows.push("日程   "+(e.allDay?"全天":(localKey(start)<key?"00:00":time(start))+" – "+(localKey(end)>key?"24:00":time(end)))+"\n"+e.title);
          }
        }else messages.push("在日历页连接手机日历后可查看日程");
      }catch{messages.push("日程读取失败");}
      if(id===seq){set(rows);info(messages.join("\n"));}
    }
    void load();
    const timer=setInterval(load,60000);
    const sub=AppState.addEventListener("change",state=>{if(state==="active")void load();});
    return ()=>{seq++;clearInterval(timer);sub.remove();};
  },[open,page,revision]);
  return <View style={page==="calendar"?{position:"absolute",top,left:10,zIndex:2}:{paddingTop:top,paddingLeft:10}}>
    <Pressable accessibilityLabel="今日消息" onPress={()=>show(true)} style={{width:44,height:46,alignItems:"center",justifyContent:"center"}}>
      <Svg width={24} height={24} viewBox="0 0 24 24"><Path d="M4 18Q2 18 4 15Q6 13 6 9A6 6 0 0 1 18 9Q18 13 20 15Q22 18 20 18Z M10 21Q12 23 14 21 M12 2V3" stroke={page==="calendar"&&t.card==="#fffdf8"?"#111":t.ink} strokeWidth={1.7} fill="none"/></Svg>
      {!!items.length&&<Text style={{position:"absolute",right:0,top:2,backgroundColor:"#dc3944",color:"white",minWidth:16,lineHeight:16,fontSize:10,textAlign:"center",borderRadius:8,overflow:"hidden"}}>{items.length}</Text>}
    </Pressable>
    {open&&<Sheet title="今日消息" onClose={()=>show(false)}><ScrollView contentContainerStyle={{padding:16,gap:12}}>
      <Text style={{color:t.muted}}>{localKey(new Date())}</Text>
      {items.map((row,i)=><Text key={i} style={{padding:16,borderRadius:16,color:t.ink,fontSize:16,lineHeight:25,backgroundColor:t.card}}>{row}</Text>)}
      {!items.length&&!notice&&<Text style={{color:t.muted}}>今天暂无安排</Text>}
      {!!notice&&<Text style={{color:t.muted}}>{notice}</Text>}
    </ScrollView></Sheet>}
  </View>;
}
