import { useEffect } from "react";
import {
  Pressable,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { triggerHaptic, type HapticKind } from "@/utils/haptics";

export type AnimatedPressableVariant = "button" | "icon" | "chip" | "card";

const VARIANT_SCALE: Record<AnimatedPressableVariant, number> = {
  button: 0.97,
  icon: 0.92,
  chip: 0.95,
  card: 0.985,
};

const VARIANT_OPACITY: Record<AnimatedPressableVariant, number> = {
  button: 0.92,
  icon: 0.86,
  chip: 0.9,
  card: 0.96,
};

const VARIANT_HAPTIC: Record<AnimatedPressableVariant, HapticKind> = {
  button: "light",
  icon: "light",
  chip: "selection",
  card: "none",
};

const PRESS_IN_EASING = Easing.out(Easing.quad);
const PRESS_OUT_EASING = Easing.out(Easing.cubic);

export interface AnimatedPressableProps
  extends Omit<PressableProps, "style"> {
  variant?: AnimatedPressableVariant;
  pressScale?: number;
  pressOpacity?: number;
  haptic?: HapticKind;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  containerClassName?: string;
}

export function AnimatedPressable({
  variant = "button",
  pressScale,
  pressOpacity,
  haptic,
  disabled,
  hitSlop,
  onPress,
  onPressIn,
  onPressOut,
  style,
  containerStyle,
  containerClassName,
  children,
  ...rest
}: AnimatedPressableProps) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const targetScale = pressScale ?? VARIANT_SCALE[variant];
  const targetOpacity = pressOpacity ?? VARIANT_OPACITY[variant];
  const hapticKind = haptic ?? VARIANT_HAPTIC[variant];

  useEffect(() => {
    if (disabled) {
      scale.set(
        reducedMotion
          ? 1
          : withTiming(1, { duration: 120, easing: PRESS_OUT_EASING }),
      );
      opacity.set(withTiming(1, { duration: 120, easing: PRESS_OUT_EASING }));
    }
  }, [disabled, opacity, reducedMotion, scale]);

  useEffect(() => {
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = (event: GestureResponderEvent) => {
    if (!disabled) {
      if (!reducedMotion) {
        scale.set(
          withTiming(targetScale, { duration: 80, easing: PRESS_IN_EASING }),
        );
      }
      opacity.set(
        withTiming(targetOpacity, { duration: 80, easing: PRESS_IN_EASING }),
      );
    }
    onPressIn?.(event);
  };

  const handlePressOut = (event: GestureResponderEvent) => {
    scale.set(
      reducedMotion
        ? 1
        : withTiming(1, { duration: 140, easing: PRESS_OUT_EASING }),
    );
    opacity.set(withTiming(1, { duration: 140, easing: PRESS_OUT_EASING }));
    onPressOut?.(event);
  };

  const handlePress = (event: GestureResponderEvent) => {
    if (!disabled) {
      triggerHaptic(hapticKind);
    }
    onPress?.(event);
  };

  return (
    <View
      className={containerClassName}
      style={containerStyle}
      hitSlop={hitSlop}
    >
      <Animated.View style={animatedStyle} hitSlop={hitSlop}>
        <Pressable
          {...rest}
          hitSlop={hitSlop}
          disabled={disabled}
          style={style}
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
        >
          {children}
        </Pressable>
      </Animated.View>
    </View>
  );
}
