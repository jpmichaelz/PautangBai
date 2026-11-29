import { useCallback, useEffect, useRef } from "react";
import { StyleProp, TextInput, TextInputProps, TextStyle } from "react-native";
import { useFocusEffect } from "expo-router";
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { cssInterop } from "nativewind";
import { formatPHP } from "@/services/interest/calculateInterest";

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

cssInterop(AnimatedTextInput, {
  className: "style",
});

function formatPHPWorklet(minorUnits: number): string {
  "worklet";
  const rounded = Math.round(minorUnits);
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;

  const wholeStr = String(whole);
  let grouped = "";
  for (let i = 0; i < wholeStr.length; i++) {
    const posFromRight = wholeStr.length - i;
    if (i > 0 && posFromRight % 3 === 0) {
      grouped += ",";
    }
    grouped += wholeStr[i];
  }

  const centsStr = cents < 10 ? `0${cents}` : String(cents);
  return `${sign}₱${grouped}.${centsStr}`;
}

export interface RollingNumberProps {
  /** Monetary amount in integer centavos (minor units). */
  value: number;
  /** Animation duration in ms. Defaults to 1100. */
  duration?: number;
  /** Initial delay in ms before rolling on first non-zero mount. Defaults to 150. */
  delayMs?: number;
  /** Cooldown in ms away from screen before replaying from 0 on focus. Defaults to 30000. */
  replayCooldownMs?: number;
  className?: string;
  style?: StyleProp<TextStyle>;
}

export function RollingNumber({
  value,
  duration = 1100,
  delayMs = 150,
  replayCooldownMs = 30_000,
  className,
  style,
}: RollingNumberProps) {
  const reducedMotion = useReducedMotion();
  const animatedValue = useSharedValue(value);
  const hasAnimatedInitial = useRef(false);
  const lastBlurredAtRef = useRef<number | null>(null);
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = value;

    if (reducedMotion) {
      animatedValue.value = value;
      return;
    }

    const delay = !hasAnimatedInitial.current && value !== 0 ? delayMs : 0;
    if (value !== 0) {
      hasAnimatedInitial.current = true;
    }

    animatedValue.value = withDelay(
      delay,
      withTiming(value, {
        duration,
        easing: Easing.out(Easing.exp),
      }),
    );
  }, [value, duration, delayMs, reducedMotion, animatedValue]);

  useFocusEffect(
    useCallback(() => {
      const target = valueRef.current;
      const blurredAt = lastBlurredAtRef.current;
      const shouldReplay =
        blurredAt !== null && Date.now() - blurredAt >= replayCooldownMs;

      if (shouldReplay && target !== 0) {
        if (reducedMotion) {
          animatedValue.value = target;
        } else {
          animatedValue.value = 0;
          animatedValue.value = withDelay(
            delayMs,
            withTiming(target, {
              duration,
              easing: Easing.out(Easing.exp),
            }),
          );
        }
      }

      return () => {
        lastBlurredAtRef.current = Date.now();
      };
    }, [animatedValue, delayMs, duration, reducedMotion, replayCooldownMs]),
  );

  const animatedProps = useAnimatedProps<TextInputProps>(() => {
    return {
      text: formatPHPWorklet(animatedValue.value),
    } as TextInputProps;
  });

  return (
    <AnimatedTextInput
      editable={false}
      pointerEvents="none"
      caretHidden
      underlineColorAndroid="transparent"
      defaultValue={formatPHP(value)}
      animatedProps={animatedProps}
      className={className}
      style={[{ padding: 0, margin: 0, fontVariant: ["tabular-nums"] }, style]}
    />
  );
}
