import { Pressable, ScrollView, Text, View } from "react-native";
import { usePalette } from "../app/theme";
import { Button, useStyles } from "./bill/BillForms";

type Props = {
  top: number;
  themeName: string;
  engineName: string;
  onOpenAppSettings: () => void;
  onOpenDataManagement: () => void;
};

export function MineDashboard({ top, themeName, engineName, onOpenAppSettings, onOpenDataManagement }: Props) {
  const theme = usePalette();
  const s = useStyles();

  return (
    <View style={{ flex: 1, backgroundColor: theme.page, paddingTop: top }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingTop: 16, paddingBottom: 24, gap: 14 }}>
        <View style={[s.card, { backgroundColor: theme.soft }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: theme.card }}>
              <Text style={{ color: theme.accent, fontSize: 24, fontWeight: "700" }}>人</Text>
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.title}>我的</Text>
              <Text style={s.sub}>NetWise 本机账本</Text>
            </View>
          </View>
          <Text style={s.sub}>资产与账单数据加密保存在本机。</Text>
        </View>

        <View style={s.card}>
          <Text style={s.title}>应用偏好</Text>
          <Pressable accessibilityRole="button" onPress={onOpenAppSettings} style={s.between}>
            <Text style={s.text}>外观</Text>
            <Text style={s.sub}>{themeName}　›</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onOpenAppSettings} style={s.between}>
            <Text style={s.text}>OCR 识别引擎</Text>
            <Text style={s.sub}>{engineName}　›</Text>
          </Pressable>
          <Button text="打开应用设置" active fill onPress={onOpenAppSettings} />
        </View>

        <View style={s.card}>
          <Text style={s.title}>数据与安全</Text>
          <Text style={s.sub}>生物识别、资产快照清理和调试数据管理。</Text>
          <Button text="打开数据管理" onPress={onOpenDataManagement} />
        </View>
      </ScrollView>
    </View>
  );
}
