import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { Frog, type FrogMood } from "@/components/frog";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const CHECK_PATH_LENGTH = 18;
const EASE_OUT = Easing.out(Easing.cubic);

export interface FrogCheckBadgeProps {
  type: "success" | "error";
  mood?: FrogMood;
  size?: "md" | "lg";
}

export function FrogCheckBadge({
  type,
  mood,
  size = "lg",
}: FrogCheckBadgeProps) {
  const reducedMotion = useReducedMotion();
  const isSuccess = type === "success";
  const isMedium = size === "md";

  const frogMood: FrogMood = mood ?? (isSuccess ? "celebrate" : "thinking");
  const containerSize = isMedium ? 92 : 104;
  const frogSize = isMedium ? 72 : 82;
  const badgeSize = isMedium ? 28 : 32;

  const frogScale = useSharedValue(reducedMotion ? 1 : 0.94);
  const frogOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const badgeScale = useSharedValue(reducedMotion ? 1 : 0.72);
  const badgeOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const checkProgress = useSharedValue(reducedMotion ? 1 : 0);
  const pulseScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      frogScale.set(1);
      frogOpacity.set(1);
      badgeScale.set(1);
      badgeOpacity.set(1);
      checkProgress.set(1);
      pulseScale.set(1);
      pulseOpacity.set(0);
      return;
    }

    frogScale.set(0.94);
    frogOpacity.set(0);
    badgeScale.set(0.72);
    badgeOpacity.set(0);
    checkProgress.set(0);
    pulseScale.set(0.98);
    pulseOpacity.set(0);

    frogScale.set(withTiming(1, { duration: 220, easing: EASE_OUT }));
    frogOpacity.set(withTiming(1, { duration: 180, easing: EASE_OUT }));

    badgeScale.set(
      withDelay(100, withTiming(1, { duration: 200, easing: EASE_OUT })),
    );
    badgeOpacity.set(
      withDelay(100, withTiming(1, { duration: 160, easing: EASE_OUT })),
    );

    if (isSuccess) {
      checkProgress.set(
        withDelay(170, withTiming(1, { duration: 280, easing: EASE_OUT })),
      );
      pulseScale.set(
        withDelay(
          120,
          withTiming(1.2, { duration: 540, easing: Easing.out(Easing.quad) }),
        ),
      );
      pulseOpacity.set(
        withDelay(
          120,
          withSequence(
            withTiming(0.38, { duration: 120, easing: EASE_OUT }),
            withTiming(0, { duration: 420, easing: Easing.out(Easing.quad) }),
          ),
        ),
      );
    }

    return () => {
      cancelAnimation(frogScale);
      cancelAnimation(frogOpacity);
      cancelAnimation(badgeScale);
      cancelAnimation(badgeOpacity);
      cancelAnimation(checkProgress);
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
    };
  }, [
    badgeOpacity,
    badgeScale,
    checkProgress,
    frogOpacity,
    frogScale,
    isSuccess,
    pulseOpacity,
    pulseScale,
    reducedMotion,
  ]);

  const frogAnimStyle = useAnimatedStyle(() => ({
    opacity: frogOpacity.value,
    transform: [{ scale: frogScale.value }],
  }));

  const badgeAnimStyle = useAnimatedStyle(() => ({
    opacity: badgeOpacity.value,
    transform: [{ scale: badgeScale.value }],
  }));

  const pulseAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: pulseOpacity.value,
  }));

  const animatedCheckProps = useAnimatedProps(() => ({
    strokeDashoffset: CHECK_PATH_LENGTH * (1 - checkProgress.value),
  }));

  return (
    <View
      style={{
        width: containerSize,
        height: containerSize,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {isSuccess && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: containerSize / 2,
              borderWidth: 2,
              borderColor: "#75C99C",
            },
            pulseAnimStyle,
          ]}
        />
      )}

      <Animated.View
        style={[
          {
            width: containerSize,
            height: containerSize,
            borderRadius: containerSize / 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: isSuccess ? "#E6F7EC" : "#FEE2E2",
            borderWidth: 2,
            borderColor: isSuccess ? "#A8DCC5" : "#FECACA",
          },
          frogAnimStyle,
        ]}
      >
        <Frog mood={frogMood} size={frogSize} />
      </Animated.View>

      <Animated.View
        style={[
          {
            position: "absolute",
            right: 2,
            bottom: 2,
            width: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize / 2,
            backgroundColor: isSuccess ? "#24724F" : "#B83D3D",
            borderWidth: 2.5,
            borderColor: "#FFFFFF",
            alignItems: "center",
            justifyContent: "center",
          },
          badgeAnimStyle,
        ]}
      >
        {isSuccess ? (
          <Svg
            width={isMedium ? 15 : 17}
            height={isMedium ? 15 : 17}
            viewBox="0 0 20 20"
            fill="none"
          >
            <AnimatedPath
              d="M4.5 10.5L8.2 14.2L15.8 6.4"
              stroke="#FFFFFF"
              strokeWidth={2.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={CHECK_PATH_LENGTH}
              animatedProps={animatedCheckProps}
            />
          </Svg>
        ) : (
          <Ionicons
            name="alert"
            size={isMedium ? 15 : 17}
            color="#FFFFFF"
          />
        )}
      </Animated.View>
    </View>
  );
}
