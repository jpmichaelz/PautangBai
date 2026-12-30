import { useCallback, useEffect } from "react";
import {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { triggerHaptic } from "@/utils/haptics";

export function useShake() {
  const translateX = useSharedValue(0);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    return () => {
      cancelAnimation(translateX);
    };
  }, [translateX]);

  const triggerShake = useCallback(() => {
    triggerHaptic("error");
    if (reducedMotion) return;
    translateX.set(
      withSequence(
        withTiming(-8, { duration: 45 }),
        withTiming(8, { duration: 50 }),
        withTiming(-6, { duration: 45 }),
        withTiming(6, { duration: 45 }),
        withTiming(-3, { duration: 40 }),
        withTiming(0, { duration: 40 }),
      ),
    );
  }, [reducedMotion, translateX]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return { animatedStyle, triggerShake };
}
