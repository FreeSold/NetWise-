import { StyleSheet } from "react-native";
import { palettes, type Palette } from "../../app/theme";

export function billStyles(t: Palette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.page },
    content: { padding: 14, gap: 12 },
    card: { backgroundColor: t.card, padding: 16, borderRadius: 18, gap: 12 },
    line: { flexDirection: "row", alignItems: "center", gap: 10 },
    between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
    fill: { flex: 1 },
    title: { color: t.ink, fontSize: 18, fontWeight: "700" },
    text: { color: t.ink, fontSize: 15, lineHeight: 22 },
    sub: { color: t.muted, fontSize: 13, lineHeight: 20 },
    value: { fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
    balance: { fontSize: 36, fontWeight: "700", color: t.ink, fontVariant: ["tabular-nums"] },
    field: { borderWidth: 1, borderColor: t.line, borderRadius: 12, backgroundColor: t.card,
      color: t.ink, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44, fontSize: 15 },
    button: { backgroundColor: t.soft, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12,
      minHeight: 42, justifyContent: "center", alignItems: "center" },
    buttonText: { color: t.accent, fontWeight: "600", fontSize: 14 },
    active: { backgroundColor: t.button },
    activeText: { color: "#fff" },
    toolbar: { flexDirection: "row", padding: 14, paddingBottom: 22, gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.line, backgroundColor: t.card },
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 14,
      backgroundColor: t.card, borderRadius: 15, marginTop: 8 },
    icon: { borderRadius: 14, backgroundColor: t.soft, width: 40, height: 40,
      alignItems: "center", justifyContent: "center" },
    warning: { color: t === palettes.mint ? "#ffc690" : "#a1461a", fontSize: 13, lineHeight: 19 },
    danger: { color: t === palettes.mint ? "#ff9e98" : "#b72838", fontWeight: "600" },
    income: { color: t === palettes.mint ? "#86edc9" : "#097654" },
    expense: { color: t === palettes.mint ? "#ffaaa3" : "#ba3d39" },
    header: { padding: 16, backgroundColor: t.card, flexDirection: "row", alignItems: "center", gap: 12 },
    disabled: { opacity: 0.45 },
    thumbnail: { width: 52, height: 74, borderRadius: 8, backgroundColor: t.soft },
    preview: { height: 440, width: "100%", backgroundColor: t.page }
  });
}
