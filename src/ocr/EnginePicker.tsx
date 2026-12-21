import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { usePalette } from "../app/theme";
import { engineNames, paddleAvailable, type Engine } from "./ocrSpace";

const key = "netwise.ocrEngine";

export function useEngine() {
  const [engine, setEngine] = useState<Engine>("mlkit");
  const selected = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    if (paddleAvailable) SecureStore.getItemAsync(key).then(saved => {
      if (!selected.current && saved === "paddle") setEngine(saved);
    }).catch(() => Alert.alert("读取识别设置失败，本次使用 ML Kit"));
  }, []);
  function select(id: Engine) {
    selected.current = true;
    setEngine(id);
    writes.current = writes.current.then(() => SecureStore.setItemAsync(key, id))
      .catch(() => Alert.alert("未能保存识别引擎设置"));
  }
  return { engine, select };
}

export function EnginePicker({ engine, select }: ReturnType<typeof useEngine>) {
  const theme = usePalette();
  return (
    <View style={{ backgroundColor: theme.card, padding: 14, borderRadius: 16, gap: 10 }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: theme.ink }}>截图识别引擎</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(["mlkit", "paddle"] as const).map(id => {
          const disabled = id === "paddle" && !paddleAvailable;
          const active = id === engine;
          return (
            <Pressable key={id} disabled={disabled} onPress={() => select(id)}
              accessibilityRole="radio" accessibilityState={{ checked: active, disabled }}
              style={{ flex: 1, paddingVertical: 12, alignItems: "center", borderRadius: 10,
                backgroundColor: active ? theme.button : theme.soft, opacity: disabled ? 0.5 : 1 }}>
              <Text style={{ color: active ? "white" : theme.ink }}>{engineNames[id]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={{ color: theme.muted, fontSize: 12 }}>
        {paddleAvailable ? "本机离线识别。导入后可用另一引擎对比同一张截图。" : "当前安装包仅支持 ML Kit。"}
      </Text>
    </View>
  );
}
