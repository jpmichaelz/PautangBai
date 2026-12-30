import React from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Frog, type FrogMood } from "@/components/frog";
import { AnimatedPressable } from "@/components/animated-pressable";
import { useLanguage } from "@/i18n";

export interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  mood?: FrogMood;
  confirmIcon?: React.ComponentProps<typeof Ionicons>["name"];
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  visible,
  title,
  message,
  confirmText,
  cancelText,
  mood = "warning",
  confirmIcon = "trash-outline",
  loading = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  const { t } = useLanguage();
  if (!visible) return null;

  const resolvedConfirmText = confirmText ?? t("common.delete");
  const resolvedCancelText = cancelText ?? t("common.cancel");

  const handleClose = () => {
    if (!loading) onCancel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable style={styles.overlay} onPress={handleClose}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View style={styles.mascotWrap}>
            <Frog mood={mood} size={74} />
          </View>

          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>

          <View style={styles.actions}>
            <AnimatedPressable
              variant="button"
              haptic="light"
              onPress={handleClose}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel={resolvedCancelText}
              containerStyle={styles.buttonSlot}
            >
              <View style={styles.cancelButton}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={styles.cancelText}
                >
                  {resolvedCancelText}
                </Text>
              </View>
            </AnimatedPressable>

            <AnimatedPressable
              variant="button"
              haptic="medium"
              onPress={onConfirm}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel={resolvedConfirmText}
              accessibilityState={{ busy: loading, disabled: loading }}
              containerStyle={styles.buttonSlot}
            >
              <View
                style={[styles.confirmButton, loading && styles.buttonDisabled]}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    {confirmIcon && (
                      <Ionicons name={confirmIcon} size={16} color="#FFFFFF" />
                    )}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={styles.confirmText}
                    >
                      {resolvedConfirmText}
                    </Text>
                  </>
                )}
              </View>
            </AnimatedPressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 38, 33, 0.72)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#FFFFFF",
    borderRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 22,
    alignItems: "center",
    shadowColor: "#0F2621",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 18,
    elevation: 12,
  },
  mascotWrap: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: "#FEE2E2",
    borderWidth: 1.5,
    borderColor: "#FECACA",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: "900",
    color: "#173D35",
    textAlign: "center",
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  message: {
    fontSize: 13.5,
    color: "#475569",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 22,
    paddingHorizontal: 4,
  },
  actions: {
    width: "100%",
    flexDirection: "row",
    gap: 10,
    padding: 8,
    borderRadius: 20,
    backgroundColor: "#F4F8F6",
    borderWidth: 1,
    borderColor: "#E2ECE7",
  },
  buttonSlot: {
    flex: 1,
  },
  cancelButton: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  cancelText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "800",
    color: "#173D35",
  },
  confirmButton: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: "#B91C1C",
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  confirmText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
});
