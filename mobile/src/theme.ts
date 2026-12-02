import { StyleSheet } from "react-native";

export const colors = {
  blue: "#315EFB",
  navy: "#16213B",
  text: "#18233B",
  muted: "#65738C",
  bg: "#F4F7FB",
  line: "#E3E9F3",
  pale: "#EDF2FF",
  white: "#FFFFFF",
  warning: "#895320",
};
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 22, gap: 18, paddingBottom: 28 },
  title: {
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.8,
    color: colors.navy,
  },
  subtitle: { fontSize: 16, lineHeight: 24, color: colors.muted },
  h2: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.3,
    color: colors.navy,
  },
  body: { fontSize: 15, lineHeight: 23, color: colors.text },
  small: { fontSize: 13, lineHeight: 19, color: colors.muted },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.8,
    color: colors.blue,
  },
  card: {
    padding: 20,
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.line,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  error: { color: "#A32D39", fontSize: 14, lineHeight: 21 },
});
