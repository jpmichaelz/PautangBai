import React, { useState, useEffect, useRef, useCallback } from "react";
// layout-critical positioning uses style props: className is not applied to Svg and absolute/zIndex are unreliable via NativeWind here
import {
  View,
  Text,
  Pressable,
  Keyboard,
  Platform,
  BackHandler,
  useWindowDimensions,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Tabs, useRouter } from "expo-router";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSQLiteContext } from "expo-sqlite";
import Svg, { Path } from "react-native-svg";
import { getLocalDateString } from "@/services/date/dateUtils";
import { FeedbackModal } from "@/components/feedback-modal";
import { AnimatedPressable } from "@/components/animated-pressable";
import { useLanguage } from "@/i18n";
import { useLocalNotifications } from "@/services/notifications/useLocalNotifications";

type BottomTabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>
>[0];

type TabRouteName = "index" | "borrowers" | "analytics" | "activity";

interface TabMeta {
  label: string;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
}

const TAB_CONFIG: Record<TabRouteName, TabMeta> = {
  index: {
    label: "Home",
    activeIcon: "home",
    inactiveIcon: "home-outline",
  },
  borrowers: {
    label: "Borrowers",
    activeIcon: "people",
    inactiveIcon: "people-outline",
  },
  analytics: {
    label: "Analytics",
    activeIcon: "pie-chart",
    inactiveIcon: "pie-chart-outline",
  },
  activity: {
    label: "Activity",
    activeIcon: "receipt",
    inactiveIcon: "receipt-outline",
  },
};

interface TabNavItemProps {
  config: TabMeta;
  isFocused: boolean;
  hasBadge: boolean;
  overdueCount: number;
  reducedMotion: boolean;
  onPress: () => void;
  onLongPress: () => void;
}

function TabNavItem({
  config,
  isFocused,
  hasBadge,
  overdueCount,
  reducedMotion,
  onPress,
  onLongPress,
}: TabNavItemProps) {
  const focusProgress = useSharedValue(isFocused ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      focusProgress.set(isFocused ? 1 : 0);
      return;
    }
    focusProgress.set(
      withTiming(isFocused ? 1 : 0, {
        duration: isFocused ? 220 : 140,
        easing: isFocused ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      }),
    );
  }, [focusProgress, isFocused, reducedMotion]);

  useEffect(() => {
    return () => {
      cancelAnimation(focusProgress);
    };
  }, [focusProgress]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: focusProgress.value,
    transform: [
      {
        scaleX: interpolate(
          focusProgress.value,
          [0, 1],
          [0.35, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  return (
    <AnimatedPressable
      variant="icon"
      haptic="selection"
      containerClassName="w-full"
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={config.label}
      onPress={onPress}
      onLongPress={onLongPress}
      className="w-full items-center justify-center py-1"
    >
      <View
        style={{
          width: 56,
          height: 30,
          alignItems: "center",
          justifyContent: "center",
          alignSelf: "center",
          position: "relative",
          marginBottom: 2,
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              width: 56,
              height: 30,
              borderRadius: 15,
              backgroundColor: "#BCE9CA",
              borderWidth: 1,
              borderColor: "#93D6AF",
            },
            indicatorStyle,
          ]}
        />
        <Ionicons
          name={isFocused ? config.activeIcon : config.inactiveIcon}
          size={21}
          color={isFocused ? "#173D35" : "#5E6F69"}
        />
        {hasBadge && (
          <View className="absolute -top-0.5 right-0.5 bg-amber border-[1.5px] border-white min-w-[16px] h-4 rounded-full items-center justify-center px-1">
            <Text
              maxFontSizeMultiplier={1}
              className="text-[9px] font-extrabold text-forest text-center"
            >
              {overdueCount > 9 ? "9+" : overdueCount}
            </Text>
          </View>
        )}
      </View>
      <Text
        className={`text-[10px] text-center self-center ${
          isFocused ? "text-forest font-bold" : "text-[#5E6F69] font-medium"
        }`}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        maxFontSizeMultiplier={1.15}
      >
        {config.label}
      </Text>
    </AnimatedPressable>
  );
}

function ImpeccableFloatingScoopedTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: BottomTabBarProps) {
  const router = useRouter();
  const db = useSQLiteContext();
  const { t } = useLanguage();
  const [overdueCount, setOverdueCount] = useState(0);
  const [borrowerCount, setBorrowerCount] = useState(0);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isMenuMounted, setIsMenuMounted] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [isNoBorrowersModalOpen, setIsNoBorrowersModalOpen] = useState(false);
  const reducedMotion = useReducedMotion();
  const menuProgress = useSharedValue(0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTabIndexRef = useRef(state.index);
  const { width: screenWidth } = useWindowDimensions();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (prevTabIndexRef.current !== state.index) {
      prevTabIndexRef.current = state.index;
      clearCloseTimer();
      menuProgress.set(0);
      setIsMenuOpen(false);
      setIsMenuMounted(false);
      setIsNoBorrowersModalOpen(false);
    }
  }, [clearCloseTimer, menuProgress, state.index]);

  const openMenu = useCallback(() => {
    Keyboard.dismiss();
    clearCloseTimer();
    setIsMenuMounted(true);
    setIsMenuOpen(true);
  }, [clearCloseTimer]);

  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  const closeMenuImmediate = useCallback(() => {
    clearCloseTimer();
    cancelAnimation(menuProgress);
    menuProgress.set(0);
    setIsMenuOpen(false);
    setIsMenuMounted(false);
  }, [clearCloseTimer, menuProgress]);

  const toggleMenu = useCallback(() => {
    if (isMenuOpen) {
      closeMenu();
    } else {
      openMenu();
    }
  }, [closeMenu, isMenuOpen, openMenu]);

  useEffect(() => {
    if (isMenuOpen && isMenuMounted) {
      clearCloseTimer();
      menuProgress.set(
        reducedMotion
          ? 1
          : withTiming(1, {
              duration: 190,
              easing: Easing.out(Easing.cubic),
            }),
      );
    } else if (!isMenuOpen && isMenuMounted) {
      clearCloseTimer();
      const closeDuration = reducedMotion ? 0 : 150;
      menuProgress.set(
        reducedMotion
          ? 0
          : withTiming(0, {
              duration: closeDuration,
              easing: Easing.in(Easing.quad),
            }),
      );
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        setIsMenuMounted(false);
      }, closeDuration + 16);
    }
  }, [clearCloseTimer, isMenuMounted, isMenuOpen, menuProgress, reducedMotion]);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, () => {
      setIsKeyboardVisible(true);
      setIsMenuOpen(false);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setIsKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeMenu();
      return true;
    });
    return () => sub.remove();
  }, [closeMenu, isMenuOpen]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
      cancelAnimation(menuProgress);
    };
  }, [clearCloseTimer, menuProgress]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: menuProgress.value,
  }));

  const fabClosedIconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      menuProgress.value,
      [0, 0.45],
      [1, 0],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        rotate: `${interpolate(menuProgress.value, [0, 1], [0, 90], Extrapolation.CLAMP)}deg`,
      },
      {
        scale: interpolate(
          menuProgress.value,
          [0, 0.5],
          [1, 0.72],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const fabOpenIconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      menuProgress.value,
      [0.45, 1],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        rotate: `${interpolate(menuProgress.value, [0, 1], [-90, 0], Extrapolation.CLAMP)}deg`,
      },
      {
        scale: interpolate(
          menuProgress.value,
          [0.45, 1],
          [0.72, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const topPillStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      menuProgress.value,
      [0.25, 1],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          menuProgress.value,
          [0.25, 1],
          [14, 0],
          Extrapolation.CLAMP,
        ),
      },
      {
        scale: interpolate(
          menuProgress.value,
          [0.25, 1],
          [0.94, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const midPillStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      menuProgress.value,
      [0.12, 0.88],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          menuProgress.value,
          [0.12, 0.88],
          [14, 0],
          Extrapolation.CLAMP,
        ),
      },
      {
        scale: interpolate(
          menuProgress.value,
          [0.12, 0.88],
          [0.94, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const bottomPillStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      menuProgress.value,
      [0, 0.75],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          menuProgress.value,
          [0, 0.75],
          [14, 0],
          Extrapolation.CLAMP,
        ),
      },
      {
        scale: interpolate(
          menuProgress.value,
          [0, 0.75],
          [0.94, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  useEffect(() => {
    let isMounted = true;
    async function checkCounts() {
      try {
        const todayStr = getLocalDateString();
        const [overdueRows, borrowerRows] = await Promise.all([
          db.getAllAsync<{ count: number }>(
            `SELECT COUNT(*) as count FROM loans WHERE status = 'active' AND due_date IS NOT NULL AND due_date < ?`,
            [todayStr],
          ),
          db.getAllAsync<{ count: number }>(
            `SELECT COUNT(*) as count FROM borrowers WHERE deleted_at IS NULL`,
          ),
        ]);
        if (isMounted) {
          if (overdueRows && overdueRows[0]) {
            setOverdueCount(overdueRows[0].count);
          }
          if (borrowerRows && borrowerRows[0]) {
            setBorrowerCount(borrowerRows[0].count);
          }
        }
      } catch {
        // silent fallback
      }
    }

    checkCounts();
    const timer = setInterval(checkCounts, 3000);
    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, [db]);

  // Floating Island Geometry
  const horizontalMargin = 16;
  const bottomOffset = Math.max(insets.bottom, 12);
  const W = Math.max(screenWidth - horizontalMargin * 2, 280);
  const H = 64; // Height of the capsule body
  const headroom = 24; // Elevation headroom for the 64px hero button
  const totalHeight = headroom + H;
  const cx = W / 2;
  const curveOffset = 52;
  const dipDepth = 48;
  const R = 28; // Outer corner radius of the floating capsule
  const k = R * 0.552285; // Cubic Bezier circle approximation factor

  // Continuous closed path for a floating capsule with a central scooped cradle
  const islandPath = `M ${R} ${headroom}
    L ${cx - curveOffset} ${headroom}
    C ${cx - 35} ${headroom}, ${cx - 35} ${headroom + dipDepth}, ${cx} ${headroom + dipDepth}
    C ${cx + 35} ${headroom + dipDepth}, ${cx + 35} ${headroom}, ${cx + curveOffset} ${headroom}
    L ${W - R} ${headroom}
    C ${W - R + k} ${headroom}, ${W} ${headroom + R - k}, ${W} ${headroom + R}
    L ${W} ${totalHeight - R}
    C ${W} ${totalHeight - R + k}, ${W - R + k} ${totalHeight}, ${W - R} ${totalHeight}
    L ${R} ${totalHeight}
    C ${R - k} ${totalHeight}, 0 ${totalHeight - R + k}, 0 ${totalHeight - R}
    L 0 ${headroom + R}
    C 0 ${headroom + R - k}, ${R - k} ${headroom}, ${R} ${headroom}
    Z`;

  const handleAction = (type: "new_loan" | "new_borrower") => {
    closeMenuImmediate();
    if (type === "new_loan") {
      if (borrowerCount === 0) {
        setIsNoBorrowersModalOpen(true);
        return;
      }
      router.push({
        pathname: "/",
        params: { action: "new_loan", t: String(Date.now()) },
      });
    } else {
      router.push({
        pathname: "/borrowers",
        params: { action: "new_borrower", t: String(Date.now()) },
      });
    }
  };

  const renderTab = (route: (typeof state.routes)[0], index: number) => {
    const config = TAB_CONFIG[route.name as TabRouteName];
    if (!config) return null;

    const isFocused = state.index === index;
    const hasBadge = route.name === "activity" && overdueCount > 0;

    const onPress = () => {
      if (isMenuOpen) closeMenu();
      const event = emitter.emit({
        type: "tabPress",
        target: route.key,
        canPreventDefault: true,
      });

      if (!isFocused && !event.defaultPrevented) {
        navigateToTab(route.key);
      }
    };

    const onLongPress = () => {
      emitter.emit({
        type: "tabLongPress",
        target: route.key,
      });
    };

    return (
      <TabNavItem
        key={route.key}
        config={config}
        isFocused={isFocused}
        hasBadge={hasBadge}
        overdueCount={overdueCount}
        reducedMotion={Boolean(reducedMotion)}
        onPress={onPress}
        onLongPress={onLongPress}
      />
    );
  };

  const currentRoute = state.routes[state.index];
  if (currentRoute?.name === "settings" || isKeyboardVisible) {
    return null;
  }

  return (
    <>
      {/* Backdrop overlay when speed-dial is open */}
      {isMenuMounted && (
        <Animated.View
          pointerEvents={isMenuOpen ? "auto" : "none"}
          style={[
            {
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 998,
            },
            backdropStyle,
          ]}
        >
          <Pressable
            className="flex-1 bg-black/15"
            onPress={closeMenu}
          />
        </Animated.View>
      )}

      {/* Floating Speed-Dial Pills above center button */}
      {isMenuMounted && (
        <View
          className="items-center justify-center gap-3"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            zIndex: 1000,
            bottom: bottomOffset + totalHeight + 10,
          }}
          pointerEvents={isMenuOpen ? "box-none" : "none"}
        >
          <Animated.View style={topPillStyle}>
            <AnimatedPressable
              variant="button"
              onPress={() => handleAction("new_borrower")}
              className="w-[228px] flex-row items-center gap-3 bg-white px-4 py-3 rounded-full border border-border/80 shadow-lg"
              style={{
                elevation: 8,
                shadowColor: "#173D35",
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.14,
                shadowRadius: 10,
              }}
            >
              <View className="w-8 h-8 rounded-full bg-forest/10 items-center justify-center shrink-0">
                <Ionicons name="person-add" size={18} color="#173D35" />
              </View>
              <Text
                numberOfLines={1}
                className="flex-1 text-[15px] font-semibold text-forest"
              >
                Add Borrower
              </Text>
            </AnimatedPressable>
          </Animated.View>

          {borrowerCount > 0 && (
            <Animated.View style={midPillStyle}>
              <AnimatedPressable
                variant="button"
                onPress={() => handleAction("new_loan")}
                className="w-[228px] flex-row items-center gap-3 bg-white px-4 py-3 rounded-full border border-border/80 shadow-lg"
                style={{
                  elevation: 8,
                  shadowColor: "#173D35",
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: 0.14,
                  shadowRadius: 10,
                }}
              >
                <View className="w-8 h-8 rounded-full bg-forest/10 items-center justify-center shrink-0">
                  <MaterialCommunityIcons
                    name="cash-plus"
                    size={20}
                    color="#173D35"
                  />
                </View>
                <Text
                  numberOfLines={1}
                  className="flex-1 text-[15px] font-semibold text-forest"
                >
                  Add Utang Record
                </Text>
              </AnimatedPressable>
            </Animated.View>
          )}

          <Animated.View style={bottomPillStyle}>
            <AnimatedPressable
              variant="button"
              onPress={() => {
                closeMenuImmediate();
                const settingsRoute = state.routes.find(
                  (r) => r.name === "settings",
                );
                if (settingsRoute) {
                  navigateToTab(settingsRoute.key);
                } else {
                  router.navigate("/settings");
                }
              }}
              className="w-[228px] flex-row items-center gap-3 bg-white px-4 py-3 rounded-full border border-border/80 shadow-lg"
              style={{
                elevation: 8,
                shadowColor: "#173D35",
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.14,
                shadowRadius: 10,
              }}
            >
              <View className="w-8 h-8 rounded-full bg-forest/10 items-center justify-center shrink-0">
                <Ionicons name="settings-outline" size={18} color="#173D35" />
              </View>
              <Text
                numberOfLines={1}
                className="flex-1 text-[15px] font-semibold text-forest"
              >
                Settings
              </Text>
            </AnimatedPressable>
          </Animated.View>
        </View>
      )}

      {/* Floating Scooped Island Container */}
      <View
        style={{
          position: "absolute",
          left: horizontalMargin,
          right: horizontalMargin,
          bottom: bottomOffset,
          height: totalHeight,
          zIndex: 999,
          shadowColor: "#173D35",
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.12,
          shadowRadius: 16,
          elevation: 8,
        }}
        pointerEvents="box-none"
      >
        {/* SVG Floating Scooped Island Path */}
        <Svg
          width={W}
          height={totalHeight}
          style={{ position: "absolute", top: 0, left: 0 }}
          pointerEvents="none"
        >
          <Path
            d={islandPath}
            fill="#FFFFFF"
            stroke="#E2E8E4"
            strokeWidth={1.5}
          />
        </Svg>

        {/* 5 Equal Columns for Tab Buttons */}
        <View
          className="flex-row items-center justify-between w-full px-0.5"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: headroom,
            height: H,
          }}
          pointerEvents="box-none"
        >
          {/* Column 1: Home */}
          <View className="flex-1 h-full items-center justify-center">
            {(() => {
              const r = state.routes.find((x) => x.name === "index");
              const idx = state.routes.findIndex((x) => x.name === "index");
              return r && renderTab(r, idx);
            })()}
          </View>

          {/* Column 2: Borrowers */}
          <View className="flex-1 h-full items-center justify-center">
            {(() => {
              const r = state.routes.find((x) => x.name === "borrowers");
              const idx = state.routes.findIndex((x) => x.name === "borrowers");
              return r && renderTab(r, idx);
            })()}
          </View>

          {/* Column 3: Center Column Spacer */}
          <View
            style={{ width: 72, height: "100%" }}
            pointerEvents="none"
          />

          {/* Column 4: Activity */}
          <View className="flex-1 h-full items-center justify-center">
            {(() => {
              const r = state.routes.find((x) => x.name === "activity");
              const idx = state.routes.findIndex((x) => x.name === "activity");
              return r && renderTab(r, idx);
            })()}
          </View>

          {/* Column 5: Analytics */}
          <View className="flex-1 h-full items-center justify-center">
            {(() => {
              const r = state.routes.find((x) => x.name === "analytics");
              const idx = state.routes.findIndex((x) => x.name === "analytics");
              return r && renderTab(r, idx);
            })()}
          </View>
        </View>

        {/* Elevated Center Hero Green Circle Button */}
        <View
          style={{
            position: "absolute",
            left: cx - 40,
            top: 0,
            width: 80,
            height: totalHeight,
            alignItems: "center",
            paddingTop: 3,
            zIndex: 60,
          }}
          pointerEvents="box-none"
        >
          <AnimatedPressable
            variant="icon"
            haptic="medium"
            onPress={toggleMenu}
            hitSlop={{ top: 10, bottom: 20, left: 10, right: 10 }}
            pressRetentionOffset={{ top: 24, bottom: 24, left: 24, right: 24 }}
            accessibilityRole="button"
            accessibilityLabel="Pautang actions"
            accessibilityState={{ expanded: isMenuOpen }}
            className={`w-[64px] h-[64px] rounded-full border-[3.5px] border-white items-center justify-center shadow-xl ${
              isMenuOpen ? "bg-bai" : "bg-forest"
            }`}
            style={{
              elevation: 10,
              shadowColor: "#173D35",
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.35,
              shadowRadius: 8,
            }}
          >
            <View className="w-8 h-8 items-center justify-center">
              <Animated.View
                style={[
                  { position: "absolute", alignItems: "center", justifyContent: "center" },
                  fabClosedIconStyle,
                ]}
              >
                <Ionicons name="add" size={32} color="#FFFFFF" />
              </Animated.View>
              <Animated.View
                style={[
                  { position: "absolute", alignItems: "center", justifyContent: "center" },
                  fabOpenIconStyle,
                ]}
              >
                <Ionicons name="close" size={30} color="#FFFFFF" />
              </Animated.View>
            </View>
          </AnimatedPressable>
        </View>
      </View>

      {/* No Borrowers Prompt */}
      {isNoBorrowersModalOpen && (
        <FeedbackModal
          visible={isNoBorrowersModalOpen}
          type="error"
          mood="thinking"
          title={t("tabs.noBorrowers.title")}
          message={t("tabs.noBorrowers.message")}
          buttonText={t("tabs.noBorrowers.button")}
          onClose={() => {
            setIsNoBorrowersModalOpen(false);
            router.push({
              pathname: "/borrowers",
              params: { action: "new_borrower", t: String(Date.now()) },
            });
          }}
        />
      )}
    </>
  );
}

export default function AppTabs() {
  const db = useSQLiteContext();
  useLocalNotifications(db);

  return (
    <Tabs
      tabBar={(props) => <ImpeccableFloatingScoopedTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        animation: "shift",
        tabBarStyle: {
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: "transparent",
          borderTopWidth: 0,
          elevation: 0,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="borrowers" options={{ title: "Borrowers" }} />
      <Tabs.Screen name="activity" options={{ title: "Activity" }} />
      <Tabs.Screen name="analytics" options={{ title: "Analytics" }} />
      <Tabs.Screen name="settings" options={{ title: "Settings" }} />
      <Tabs.Screen name="login" options={{ href: null }} />
      <Tabs.Screen name="register" options={{ href: null }} />
    </Tabs>
  );
}
