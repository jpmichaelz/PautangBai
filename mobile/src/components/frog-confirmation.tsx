import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { FullWindowOverlay } from "react-native-screens";
import { type FrogMood } from "@/components/frog";
import { FrogCheckBadge } from "@/components/frog-check-badge";
import { triggerHaptic } from "@/utils/haptics";

const EASE_OUT = Easing.out(Easing.cubic);
const EASE_IN = Easing.in(Easing.quad);
const EXIT_DURATION_MS = 160;
const SCREEN_READER_MIN_DURATION_MS = 3000;

export interface FrogConfirmationOptions {
  type?: "success" | "error";
  mood?: FrogMood;
  title: string;
  message?: string;
  durationMs?: number;
  delayMs?: number;
}

interface ActiveConfirmation extends FrogConfirmationOptions {
  id: number;
  type: "success" | "error";
  durationMs: number;
}

type ConfirmationListener = (item: ActiveConfirmation | null) => void;

const listeners = new Set<ConfirmationListener>();
let confirmationSeq = 0;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function clearPendingTimer() {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
}

export function showFrogConfirmation(options: FrogConfirmationOptions): void {
  clearPendingTimer();
  const payload: ActiveConfirmation = {
    ...options,
    id: ++confirmationSeq,
    type: options.type ?? "success",
    durationMs: options.durationMs ?? 1500,
  };

  const emit = () => {
    listeners.forEach((listener) => listener(payload));
  };

  if (options.delayMs && options.delayMs > 0) {
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      emit();
    }, options.delayMs);
  } else {
    emit();
  }
}

export function hideFrogConfirmation(): void {
  clearPendingTimer();
  listeners.forEach((listener) => listener(null));
}

function ConfirmationCard({
  item,
  onFinished,
}: {
  item: ActiveConfirmation;
  onFinished: (id: number) => void;
}) {
  const reducedMotion = useReducedMotion();
  const backdropOpacity = useSharedValue(0);
  const cardOpacity = useSharedValue(0);
  const cardScale = useSharedValue(reducedMotion ? 1 : 0.96);
  const cardTranslateY = useSharedValue(reducedMotion ? 0 : 12);

  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isClosingRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const beginClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    clearTimers();

    if (reducedMotion) {
      backdropOpacity.set(withTiming(0, { duration: 100 }));
      cardOpacity.set(withTiming(0, { duration: 100 }));
      exitTimerRef.current = setTimeout(() => {
        exitTimerRef.current = null;
        onFinished(item.id);
      }, 110);
      return;
    }

    backdropOpacity.set(
      withTiming(0, { duration: EXIT_DURATION_MS, easing: EASE_IN }),
    );
    cardOpacity.set(
      withTiming(0, { duration: EXIT_DURATION_MS, easing: EASE_IN }),
    );
    cardScale.set(
      withTiming(0.97, { duration: EXIT_DURATION_MS, easing: EASE_IN }),
    );
    cardTranslateY.set(
      withTiming(6, { duration: EXIT_DURATION_MS, easing: EASE_IN }),
    );

    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      onFinished(item.id);
    }, EXIT_DURATION_MS + 10);
  }, [
    backdropOpacity,
    cardOpacity,
    cardScale,
    cardTranslateY,
    clearTimers,
    item.id,
    onFinished,
    reducedMotion,
  ]);

  useEffect(() => {
    let mounted = true;
    isClosingRef.current = false;

    const announcement = item.message
      ? `${item.title}. ${item.message}`
      : item.title;
    AccessibilityInfo.announceForAccessibility(announcement);
    triggerHaptic(item.type === "success" ? "success" : "error");

    if (reducedMotion) {
      backdropOpacity.set(withTiming(1, { duration: 140 }));
      cardOpacity.set(withTiming(1, { duration: 140 }));
      cardScale.set(1);
      cardTranslateY.set(0);
    } else {
      backdropOpacity.set(withTiming(1, { duration: 180, easing: EASE_OUT }));
      cardOpacity.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
      cardScale.set(withTiming(1, { duration: 220, easing: EASE_OUT }));
      cardTranslateY.set(withTiming(0, { duration: 220, easing: EASE_OUT }));
    }

    const scheduleAutoClose = (durationMs: number) => {
      if (!mounted || isClosingRef.current) return;
      dismissTimerRef.current = setTimeout(() => {
        dismissTimerRef.current = null;
        beginClose();
      }, durationMs);
    };

    AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        const finalDuration = enabled
          ? Math.max(item.durationMs, SCREEN_READER_MIN_DURATION_MS)
          : item.durationMs;
        scheduleAutoClose(finalDuration);
      })
      .catch(() => {
        scheduleAutoClose(item.durationMs);
      });

    return () => {
      mounted = false;
      clearTimers();
      cancelAnimation(backdropOpacity);
      cancelAnimation(cardOpacity);
      cancelAnimation(cardScale);
      cancelAnimation(cardTranslateY);
    };
  }, [
    backdropOpacity,
    beginClose,
    cardOpacity,
    cardScale,
    cardTranslateY,
    clearTimers,
    item.durationMs,
    item.message,
    item.title,
    item.type,
    reducedMotion,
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

  const content = (
    <View style={styles.overlay} accessibilityViewIsModal>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}
      />

      <Pressable
        style={styles.pressLayer}
        onPress={beginClose}
        accessibilityRole="button"
        accessibilityLabel={
          item.message ? `${item.title}. ${item.message}` : item.title
        }
        accessibilityHint="Tap anywhere to dismiss"
      >
        <Animated.View style={[styles.card, cardStyle]}>
          <View style={styles.badgeWrap}>
            <FrogCheckBadge
              type={item.type}
              mood={
                item.mood ??
                (item.type === "success" ? "celebrate" : "thinking")
              }
              size="md"
            />
          </View>

          <Text style={styles.title}>{item.title}</Text>
          {item.message ? (
            <Text style={styles.message}>{item.message}</Text>
          ) : null}
        </Animated.View>
      </Pressable>
    </View>
  );

  if (Platform.OS === "ios") {
    return <FullWindowOverlay>{content}</FullWindowOverlay>;
  }

  if (Platform.OS === "android") {
    return (
      <Modal
        visible
        transparent
        animationType="none"
        statusBarTranslucent
        hardwareAccelerated
        onRequestClose={beginClose}
      >
        {content}
      </Modal>
    );
  }

  return content;
}

export function FrogConfirmationHost() {
  const [active, setActive] = useState<ActiveConfirmation | null>(null);

  useEffect(() => {
    const listener: ConfirmationListener = (next) => {
      setActive(next);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const handleFinished = useCallback((finishedId: number) => {
    setActive((curr) => (curr && curr.id === finishedId ? null : curr));
  }, []);

  if (!active) return null;

  return (
    <ConfirmationCard
      key={active.id}
      item={active}
      onFinished={handleFinished}
    />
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
    elevation: 60,
  },
  backdrop: {
    backgroundColor: "rgba(15, 38, 33, 0.36)",
  },
  pressLayer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 28,
  },
  card: {
    width: "100%",
    maxWidth: 276,
    backgroundColor: "#FFFFFF",
    borderRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2ECE7",
    shadowColor: "#0F2621",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 14,
  },
  badgeWrap: {
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: "900",
    color: "#173D35",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  message: {
    fontSize: 13,
    fontWeight: "500",
    color: "#66716D",
    textAlign: "center",
    lineHeight: 18,
    marginTop: 5,
  },
});
