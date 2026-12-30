import { useCallback, useEffect, useRef, useState } from "react";
import {
  StyleProp,
  StyleSheet,
  TextInput,
  TextInputProps,
  TextStyle,
  useWindowDimensions,
} from "react-native";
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

const TAILWIND_FONT_SIZES: Record<string, number> = {
  "text-xs": 12,
  "text-sm": 14,
  "text-base": 16,
  "text-lg": 18,
  "text-xl": 20,
  "text-2xl": 24,
  "text-3xl": 30,
  "text-4xl": 36,
};

function resolveBaseFontSize(
  className?: string,
  style?: StyleProp<TextStyle>,
): number {
  const flattened = StyleSheet.flatten(style);
  if (flattened?.fontSize) return flattened.fontSize;
  if (className) {
    const tokens = className.split(/\s+/);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const size = TAILWIND_FONT_SIZES[tokens[i]];
      if (size) return size;
    }
  }
  return 16;
}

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
  const { fontScale } = useWindowDimensions();
  const animatedValue = useSharedValue(value);
  const hasAnimatedInitial = useRef(false);
  const lastBlurredAtRef = useRef<number | null>(null);
  const valueRef = useRef(value);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    valueRef.current = value;

    if (reducedMotion) {
      animatedValue.set(value);
      return;
    }

    const delay = !hasAnimatedInitial.current && value !== 0 ? delayMs : 0;
    if (value !== 0) {
      hasAnimatedInitial.current = true;
    }

    animatedValue.set(
      withDelay(
        delay,
        withTiming(value, {
          duration,
          easing: Easing.out(Easing.exp),
        }),
      ),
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
          animatedValue.set(target);
        } else {
          animatedValue.set(0);
          animatedValue.set(
            withDelay(
              delayMs,
              withTiming(target, {
                duration,
                easing: Easing.out(Easing.exp),
              }),
            ),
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

  const formatted = formatPHP(value);
  const baseFontSize = resolveBaseFontSize(className, style);
  const effectiveScale = Math.min(Math.max(fontScale || 1, 1), 1.2);
  const effectiveBaseSize = baseFontSize * effectiveScale;
  const estimatedWidth = formatted.length * effectiveBaseSize * 0.64;
  const fittedFontSize =
    containerWidth > 0 && estimatedWidth > containerWidth
      ? Math.max(
          Math.floor(baseFontSize * 0.68),
          Math.floor(
            (containerWidth / (formatted.length * 0.64 * effectiveScale)) * 10,
          ) / 10,
        )
      : undefined;

  return (
    <AnimatedTextInput
      editable={false}
      pointerEvents="none"
      caretHidden
      maxFontSizeMultiplier={1.2}
      underlineColorAndroid="transparent"
      defaultValue={formatted}
      animatedProps={animatedProps}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 0 && w !== containerWidth) {
          setContainerWidth(w);
        }
      }}
      className={className}
      style={[
        { width: "100%", padding: 0, margin: 0, fontVariant: ["tabular-nums"] },
        style,
        fittedFontSize ? { fontSize: fittedFontSize } : undefined,
      ]}
    />
  );
}
