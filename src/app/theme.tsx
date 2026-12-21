import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, useColorScheme, View } from "react-native";
import * as SecureStore from "expo-secure-store";

export const palettes = {
  blue: { name:"晴空蓝", page:"#f2f6fc", card:"#ffffff", ink:"#142944", muted:"#526782", accent:"#205ede", button:"#1853c6", soft:"#e6efff", line:"#d9e4f4", dots:["#2468ed","#38a899","#eab75b","#9179dc","#83b8ff"] },
  mint: { name:"夜色薄荷", page:"#111922", card:"#1c2631", ink:"#f6f8fa", muted:"#acbbcc", accent:"#98efcd", button:"#226857", soft:"#28483f", line:"#354350", dots:["#94edce","#75a9fb","#ecc474","#cc9df5","#528e84"] },
  paper: { name:"暖白账本", page:"#faf7ef", card:"#fffdf8", ink:"#333127", muted:"#756a5b", accent:"#a34724", button:"#a34724", soft:"#fae8d9", line:"#e8dece", dots:["#b65330","#d99a54","#9ca490","#6c806f","#e3bd99"] }
};
export type Palette = typeof palettes.blue;
type Choice = keyof typeof palettes | "system";
export const Theme = createContext(palettes.blue);
export const usePalette = () => useContext(Theme);
const key = "netwise.theme";
const options: Choice[] = ["blue", "mint", "paper", "system"];

export function useAppearance() {
  const system = useColorScheme();
  const [choice, setChoice] = useState<Choice>("blue");
  const changed = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    async function restore() {
      const value = await SecureStore.getItemAsync(key);
      const saved = options.find(id => id === value) ??
        ((await SecureStore.getItemAsync("netwise.assetDarkMode")) === "true" ? "mint" : "blue");
      if (active && !changed.current) setChoice(saved);
    }
    restore().catch(() => Alert.alert("未能读取外观设置"));
    return () => { active = false; };
  }, []);
  const theme = palettes[choice === "system" ? system === "dark" ? "mint" : "blue" : choice];
  function select(id: Choice) {
    changed.current = true;
    setChoice(id);
    writes.current = writes.current.then(() => SecureStore.setItemAsync(key,id))
      .catch(() => Alert.alert("外观已切换，但未能保存"));
  }
  const picker = (
    <View style={{backgroundColor:theme.card,borderRadius:18,padding:14,gap:12}}>
      <Text style={{color:theme.ink,fontSize:16,fontWeight:"700"}}>外观</Text>
      <View style={{flexDirection:"row",gap:6}}>
        {options.map(id => {
          const active = choice === id;
          const sample = id === "system" ? theme : palettes[id];
          return <Pressable key={id} accessibilityRole="radio" accessibilityState={{checked:active}}
            onPress={() => select(id)} style={{flex:1,alignItems:"center",gap:7,paddingVertical:10,
              backgroundColor:sample.page,borderRadius:12,borderWidth:1.5,borderColor:active ? theme.accent : theme.line}}>
            <Text style={{color:sample.accent,fontWeight:"bold"}}>{active ? "✓" : "●"}</Text>
            <Text style={{fontSize:12,color:sample.ink}}>{id === "system" ? "跟随系统" : sample.name}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  );
  return {theme,picker};
}
