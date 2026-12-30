import React, { useEffect } from "react";
import {
  AccessibilityInfo,
  View,
  Text,
  Pressable,
  StyleSheet,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { type FrogMood } from "@/components/frog";
import { FrogCheckBadge } from "@/components/frog-check-badge";
import { AnimatedPressable } from "@/components/animated-pressable";
import { triggerHaptic } from "@/utils/haptics";
import { useLanguage } from "@/i18n";

const EASE_OUT = Easing.out(Easing.cubic);

export interface FeedbackModalProps {
  visible: boolean;
  type: "success" | "error";
  mood?: FrogMood;
  title: string;
  message: string;
  buttonText?: string;
  onClose: () => void;
  onPrimaryPress?: () => void;
  primaryIcon?: React.ComponentProps<typeof Ionicons>["name"];
  secondaryButtonText?: string;
  onSecondaryPress?: () => void;
}

export function FeedbackModal({
  visible,
  type,
  mood,
  title,
  message,
  buttonText,
  onClose,
  onPrimaryPress,
  primaryIcon,
  secondaryButtonText,
  onSecondaryPress,
}: FeedbackModalProps) {
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const backdropOpacity = useSharedValue(0);
  const cardOpacity = useSharedValue(0);
  const cardScale = useSharedValue(reducedMotion ? 1 : 0.96);
  const cardTranslateY = useSharedValue(reducedMotion ? 0 : 14);

  useEffect(() => {
    if (!visible) return;
    AccessibilityInfo.announceForAccessibility(`${title}. ${message}`);
    triggerHaptic(type === "success" ? "success" : "error");
  }, [visible, title, message, type]);

  useEffect(() => {
    if (!visible) {
      backdropOpacity.set(0);
      cardOpacity.set(0);
      cardScale.set(reducedMotion ? 1 : 0.96);
      cardTranslateY.set(reducedMotion ? 0 : 14);
      return;
    }

    if (reducedMotion) {
      backdropOpacity.set(withTiming(1, { duration: 140 }));
      cardOpacity.set(withTiming(1, { duration: 140 }));
      cardScale.set(1);
      cardTranslateY.set(0);
    } else {
      backdropOpacity.set(0);
      cardOpacity.set(0);
      cardScale.set(0.96);
      cardTranslateY.set(14);

      backdropOpacity.set(withTiming(1, { duration: 180, easing: EASE_OUT }));
      cardOpacity.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
      cardScale.set(withTiming(1, { duration: 220, easing: EASE_OUT }));
      cardTranslateY.set(withTiming(0, { duration: 220, easing: EASE_OUT }));
    }

    return () => {
      cancelAnimation(backdropOpacity);
      cancelAnimation(cardOpacity);
      cancelAnimation(cardScale);
      cancelAnimation(cardTranslateY);
    };
  }, [
    backdropOpacity,
    cardOpacity,
    cardScale,
    cardTranslateY,
    reducedMotion,
    visible,
  ]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const cardStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    transform: [
      { translateY: cardTranslateY.value },
      { scale: cardScale.value },
    ],
  }));

  if (!visible) return null;

  const resolvedButtonText = buttonText ?? t("common.continue");
  const isSuccess = type === "success";
  const frogMood: FrogMood = mood || (isSuccess ? "celebrate" : "thinking");

  return (
    <View style={styles.overlay} accessibilityViewIsModal>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}
      />

      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t("common.dismissDialog")}
      />

      <View style={styles.centerLayer} pointerEvents="box-none">
        <Animated.View style={[styles.cardWrap, cardStyle]}>
          <View style={styles.card}>
            <View style={styles.badgeWrap}>
              <FrogCheckBadge type={type} mood={frogMood} size="lg" />
            </View>

            <Text style={styles.title}>{title}</Text>
            <Text style={styles.message}>{message}</Text>

            {/* Background lives on inner Views: style functions on Pressable get dropped by NativeWind interop. */}
            <View style={styles.actions}>
              <AnimatedPressable
                variant="button"
                containerStyle={styles.actionItem}
                onPress={onPrimaryPress ?? onClose}
                accessibilityRole="button"
                accessibilityLabel={resolvedButtonText}
              >
                <View
                  style={[
                    styles.button,
                    isSuccess ? styles.successButton : styles.errorButton,
                  ]}
                >
                  {primaryIcon && (
                    <Ionicons name={primaryIcon} size={20} color="#FFFFFF" />
                  )}
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={styles.buttonText}
                  >
                    {resolvedButtonText}
                  </Text>
                </View>
              </AnimatedPressable>

              {secondaryButtonText && onSecondaryPress && (
                <AnimatedPressable
                  variant="chip"
                  haptic="light"
                  containerStyle={styles.actionItem}
                  onPress={onSecondaryPress}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={secondaryButtonText}
                >
                  <View style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>
                      {secondaryButtonText}
                    </Text>
                  </View>
                </AnimatedPressable>
              )}
            </View>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    elevation: 50,
  },
  backdrop: {
    backgroundColor: "rgba(15, 38, 33, 0.45)",
  },
  centerLayer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  cardWrap: {
    width: "100%",
    maxWidth: 332,
  },
  card: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 22,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2ECE7",
    shadowColor: "#0F2621",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 14,
  },
  badgeWrap: {
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: "900",
    color: "#173D35",
    textAlign: "center",
    marginBottom: 6,
    letterSpacing: -0.3,
  },
  message: {
    fontSize: 13.5,
    color: "#66716D",
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 22,
    paddingHorizontal: 6,
  },
  actions: {
    width: "100%",
    gap: 8,
  },
  actionItem: {
    width: "100%",
  },
  button: {
    width: "100%",
    minHeight: 50,
    borderRadius: 999,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  successButton: {
    backgroundColor: "#173D35",
  },
  errorButton: {
    backgroundColor: "#B83D3D",
  },
  buttonText: {
    flexShrink: 1,
    color: "#FFFFFF",
    fontSize: 14.5,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  secondaryButton: {
    width: "100%",
    minHeight: 44,
    borderRadius: 999,
    justifyContent: "center",
    alignItems: "center",
  },
  secondaryButtonText: {
    color: "#287A63",
    fontSize: 13.5,
    fontWeight: "700",
  },
});
