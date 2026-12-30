import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

export type HapticKind = "light" | "medium" | "selection" | "success" | "error" | "none";

export function triggerHaptic(kind: HapticKind): void {
  if (kind === "none" || Platform.OS === "web") return;

  try {
    if (kind === "light") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else if (kind === "medium") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } else if (kind === "selection") {
      Haptics.selectionAsync().catch(() => {});
    } else if (kind === "success") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
    } else if (kind === "error") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
    }
  } catch {
    // Unsupported device or simulator
  }
}
