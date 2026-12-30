import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { RollingNumber } from "@/components/rolling-number";
import { useLanguage } from "@/i18n";

export interface MonthlyChartPoint {
  monthKey: string; // "YYYY-MM"
  label: string; // e.g. "Nov"
  lentMinor: number;
  profitMinor: number;
}

type ChartMetric = "profit" | "lent";

const BAR_MAX_HEIGHT = 128;

// Inline style (not className): toggling `shadow-*` classes after first render
// makes NativeWind remount the Pressable and log a CssInterop upgrade warning.
const ACTIVE_PILL_STYLE = {
  backgroundColor: "#FFFFFF",
  shadowColor: "#000",
  shadowOpacity: 0.08,
  shadowRadius: 2,
  shadowOffset: { width: 0, height: 1 },
  elevation: 1,
} as const;

function formatCompactPHP(minorUnits: number): string {
  const pesos = Math.round(minorUnits / 100);
  if (pesos >= 1_000_000) return `₱${(pesos / 1_000_000).toFixed(1)}M`;
  if (pesos >= 1_000)
    return `₱${(pesos / 1_000).toFixed(pesos >= 10_000 ? 0 : 1)}k`;
  return `₱${pesos}`;
}

interface AnimatedBarProps {
  valueMinor: number;
  maxMinor: number;
  color: string;
  mutedColor: string;
  isSelected: boolean;
  hasSelection: boolean;
  index: number;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}

function AnimatedBar({
  valueMinor,
  maxMinor,
  color,
  mutedColor,
  isSelected,
  hasSelection,
  index,
  label,
  accessibilityLabel,
  onPress,
}: AnimatedBarProps) {
  const reducedMotion = useReducedMotion();
  const targetHeight =
    maxMinor > 0 && valueMinor > 0
      ? Math.max(6, Math.round((valueMinor / maxMinor) * BAR_MAX_HEIGHT))
      : valueMinor > 0
        ? 6
        : 2;

  const height = useSharedValue(reducedMotion ? targetHeight : 2);

  useEffect(() => {
    if (reducedMotion) {
      height.value = targetHeight;
      return;
    }
    height.value = withDelay(
      index * 45,
      withTiming(targetHeight, {
        duration: 550,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [targetHeight, index, reducedMotion, height]);

  const barStyle = useAnimatedStyle(() => ({
    height: height.value,
  }));

  const barColor =
    valueMinor === 0
      ? "#E2E8F0"
      : !hasSelection || isSelected
        ? color
        : mutedColor;

  return (
    <Pressable
      onPress={onPress}
      className="flex-1 items-center active:opacity-80"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <View
        className="w-full items-center justify-end"
        style={{ height: BAR_MAX_HEIGHT }}
      >
        <Animated.View
          style={[
            barStyle,
            {
              width: "56%",
              maxWidth: 32,
              minWidth: 16,
              backgroundColor: barColor,
              borderTopLeftRadius: 8,
              borderTopRightRadius: 8,
              borderBottomLeftRadius: valueMinor === 0 ? 4 : 3,
              borderBottomRightRadius: valueMinor === 0 ? 4 : 3,
            },
          ]}
        />
      </View>
      <Text
        className={`text-[11px] mt-2 ${
          isSelected ? "font-black text-forest-900" : "font-semibold text-slate"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export interface MonthlyBarChartProps {
  data: MonthlyChartPoint[];
}

export function MonthlyBarChart({ data }: MonthlyBarChartProps) {
  const { t } = useLanguage();
  const [metric, setMetric] = useState<ChartMetric>("profit");
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const values = useMemo(
    () => data.map((d) => (metric === "profit" ? d.profitMinor : d.lentMinor)),
    [data, metric],
  );

  const maxMinor = useMemo(() => Math.max(0, ...values), [values]);
  const totalMinor = useMemo(
    () => values.reduce((sum, v) => sum + v, 0),
    [values],
  );

  const selectedPoint =
    selectedIndex !== null && data[selectedIndex] ? data[selectedIndex] : null;
  const headlineMinor = selectedPoint
    ? metric === "profit"
      ? selectedPoint.profitMinor
      : selectedPoint.lentMinor
    : totalMinor;

  const isProfit = metric === "profit";
  const activeColor = isProfit ? "#059669" : "#D97706";
  const mutedColor = isProfit ? "#A7F3D0" : "#FDE68A";

  const handleMetricChange = (next: ChartMetric) => {
    if (next === metric) return;
    setMetric(next);
    setSelectedIndex(null);
  };

  return (
    <View className="rounded-3xl p-5 bg-white border border-border gap-4">
      {/* Header + Metric Toggle */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1">
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className="text-base font-black text-forest-900"
          >
            {t("chart.title")}
          </Text>
          <Text className="text-xs text-slate font-medium">
            {t("chart.subtitle", { count: data.length })}
          </Text>
        </View>

        <View className="w-9 h-9 rounded-2xl bg-slate-100 items-center justify-center">
          <Ionicons
            name="bar-chart-outline"
            size={18}
            color={isProfit ? "#047857" : "#B45309"}
          />
        </View>
      </View>

      {/* Pill Toggle */}
      <View className="flex-row p-1 rounded-2xl bg-slate-100">
        <Pressable
          onPress={() => handleMetricChange("profit")}
          className="flex-1 py-2 px-2 rounded-xl items-center justify-center"
          style={isProfit ? ACTIVE_PILL_STYLE : undefined}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className={`text-xs font-extrabold ${
              isProfit ? "text-emerald-700" : "text-slate"
            }`}
          >
            {t("chart.profitPill")}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => handleMetricChange("lent")}
          className="flex-1 py-2 px-2 rounded-xl items-center justify-center"
          style={!isProfit ? ACTIVE_PILL_STYLE : undefined}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className={`text-xs font-extrabold ${
              !isProfit ? "text-amber-700" : "text-slate"
            }`}
          >
            {t("chart.lentPill")}
          </Text>
        </Pressable>
      </View>

      {/* Headline Value */}
      <View className="flex-row items-baseline justify-between gap-2">
        <View className="flex-1 min-w-0">
          <Text
            numberOfLines={1}
            className="text-[11px] font-bold text-slate uppercase tracking-wider"
          >
            {selectedPoint
              ? `${selectedPoint.label} (${selectedPoint.monthKey})`
              : t("chart.monthTotal", { count: data.length })}
          </Text>
          <RollingNumber
            value={headlineMinor}
            duration={700}
            delayMs={0}
            className={`text-2xl font-black mt-0.5 ${
              isProfit ? "text-emerald-700" : "text-amber-700"
            }`}
          />
        </View>

        {selectedPoint ? (
          <Pressable
            onPress={() => setSelectedIndex(null)}
            className="px-2.5 py-1 rounded-full bg-slate-100 active:opacity-75 shrink-0"
          >
            <Text
              numberOfLines={1}
              className="text-[11px] font-bold text-slate"
            >
              {t("chart.showTotal")}
            </Text>
          </Pressable>
        ) : (
          <Text
            numberOfLines={1}
            className="text-[11px] font-semibold text-slate-400 shrink-0"
          >
            {t("chart.peak", { amount: formatCompactPHP(maxMinor) })}
          </Text>
        )}
      </View>

      {/* Bar Chart Area */}
      <View className="pt-2">
        <View className="relative">
          {/* Subtle Gridlines */}
          <View
            pointerEvents="none"
            className="absolute left-0 right-0 top-0 justify-between"
            style={{ height: BAR_MAX_HEIGHT }}
          >
            <View className="border-b border-dashed border-slate-200/80" />
            <View className="border-b border-dashed border-slate-200/80" />
            <View className="border-b border-slate-200" />
          </View>

          <View className="flex-row items-end gap-1">
            {data.map((point, idx) => (
              <AnimatedBar
                key={point.monthKey}
                valueMinor={isProfit ? point.profitMinor : point.lentMinor}
                maxMinor={maxMinor}
                color={activeColor}
                mutedColor={mutedColor}
                isSelected={selectedIndex === idx}
                hasSelection={selectedIndex !== null}
                index={idx}
                label={point.label}
                accessibilityLabel={t("chart.barA11y", { label: point.label })}
                onPress={() =>
                  setSelectedIndex((prev) => (prev === idx ? null : idx))
                }
              />
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}
