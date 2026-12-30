import React, { useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  StyleSheet,
  useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/theme";
import { useLanguage } from "@/i18n";

export interface CardActionMenuItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
  onPress: () => void;
}

interface CardActionMenuProps {
  items: CardActionMenuItem[];
  accessibilityLabel?: string;
}

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MENU_WIDTH = 196;
const ITEM_HEIGHT = 44;

export function CardActionMenu({
  items,
  accessibilityLabel,
}: CardActionMenuProps) {
  const { t } = useLanguage();
  const resolvedAccessibilityLabel =
    accessibilityLabel ?? t("common.moreActions");
  const triggerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [visible, setVisible] = useState(false);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const openMenu = (e: GestureResponderEvent) => {
    e.stopPropagation();
    if (!triggerRef.current) {
      setVisible(true);
      return;
    }
    triggerRef.current.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setVisible(true);
    });
  };

  const closeMenu = () => setVisible(false);

  const handleSelect = (item: CardActionMenuItem) => {
    setVisible(false);
    item.onPress();
  };

  const estimatedMenuHeight = items.length * ITEM_HEIGHT + 12;

  let top = anchor ? anchor.y + anchor.height + 6 : 80;
  if (anchor && top + estimatedMenuHeight > screenHeight - 24) {
    top = Math.max(24, anchor.y - estimatedMenuHeight - 6);
  }
  const right = anchor
    ? Math.max(
        12,
        Math.min(
          screenWidth - MENU_WIDTH - 12,
          screenWidth - (anchor.x + anchor.width),
        ),
      )
    : 16;

  return (
    <>
      <View ref={triggerRef} collapsable={false}>
        <Pressable
          onPress={openMenu}
          hitSlop={4}
          className="w-10 h-10 rounded-full items-center justify-center active:bg-slate-100"
          accessibilityRole="button"
          accessibilityLabel={resolvedAccessibilityLabel}
        >
          <Ionicons
            name="ellipsis-vertical"
            size={18}
            color={Colors.light.textSecondary}
          />
        </Pressable>
      </View>

      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={closeMenu}
      >
        <View style={StyleSheet.absoluteFill}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeMenu}
            accessibilityRole="button"
            accessibilityLabel={t("common.closeMenu")}
          />

          <View
            style={[
              styles.dropdown,
              {
                top,
                right,
                width: MENU_WIDTH,
              },
            ]}
          >
            {items.map((item, idx) => {
              const isLast = idx === items.length - 1;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => handleSelect(item)}
                  className={`min-h-[44px] px-3.5 py-2.5 flex-row items-center gap-2.5 active:bg-slate-50 ${
                    !isLast ? "border-b border-slate-100" : ""
                  }`}
                  accessibilityRole="menuitem"
                  accessibilityLabel={item.label}
                >
                  <Ionicons
                    name={item.icon}
                    size={16}
                    color={
                      item.destructive
                        ? Colors.light.danger
                        : Colors.light.primaryDark
                    }
                  />
                  <Text
                    numberOfLines={1}
                    className={`text-xs font-bold flex-1 ${
                      item.destructive ? "text-danger" : "text-ink"
                    }`}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  dropdown: {
    position: "absolute",
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: "hidden",
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 8,
  },
});
