import { Pressable, Text, View } from "react-native";
import { usePalette } from "../app/theme";

export type ActionToolbarAction = {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
};

export function ActionToolbar({ actions }: { actions: ActionToolbarAction[] }) {
  const theme = usePalette();
  return (
    <View style={{
      flexDirection: "row",
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 14,
      gap: 10,
      borderTopWidth: 0.5,
      borderColor: theme.line,
      backgroundColor: theme.card
    }}>
      {actions.map(action => (
        <Pressable
          key={action.label}
          accessibilityRole="button"
          disabled={action.disabled}
          onPress={action.onPress}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 44,
            paddingHorizontal: 10,
            paddingVertical: 9,
            borderRadius: 12,
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: action.primary ? theme.button : theme.soft,
            opacity: action.disabled ? 0.45 : pressed ? 0.72 : 1
          })}
        >
          <Text style={{
            color: action.primary ? "#fff" : theme.accent,
            fontSize: 14,
            fontWeight: "600",
            textAlign: "center"
          }}>{action.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
