import { useRef, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@mygolfpassport/shared';
import PlusIcon from '@/components/icons/PlusIcon';
import { secondaryButton, secondaryButtonText, sheetStyle } from '@/components/ReportSheet';
import { bodyFont } from '@/lib/fonts';

/**
 * The centre "Add" slot of the bottom tab bar: a gold gradient circle that
 * opens a small sheet with the things you can add — log a round, post a tee
 * time, add a friend. It used to open /log directly; the sheet makes tee
 * times and friends findable from the one button everybody already uses.
 * Used as a Tabs.Screen `tabBarButton`, so it must provide its own layout.
 */

type Action = {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  href: () => Href;
};

const ACTIONS: Action[] = [
  { label: 'Log a round', icon: 'flag-outline', href: () => '/log' },
  { label: 'Post a tee time', icon: 'calendar-outline', href: () => '/tee-times/new' },
  {
    label: 'Add a friend',
    icon: 'person-add-outline',
    // Social stays mounted as a tab; `at` makes a repeat ?tab=friends count
    // as new so the subtab switches even if Social is already open.
    href: () => ({ pathname: '/(tabs)/social', params: { tab: 'friends', at: String(Date.now()) } }),
  },
];

export default function AddCourseTabButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // iOS can't present /log (a native modal) while this sheet is still
  // sliding away, so on iOS the navigation waits for onDismiss.
  const pending = useRef<Href | null>(null);

  function choose(action: Action) {
    const href = action.href();
    if (Platform.OS === 'ios') {
      pending.current = href;
      setOpen(false);
    } else {
      setOpen(false);
      router.push(href);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add"
        accessibilityHint="Log a round, post a tee time or add a friend"
        onPress={() => setOpen(true)}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-start' }}
      >
        <View style={{ width: 40, alignItems: 'center' }}>
          <View
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <LinearGradient
              colors={[colors.accent.goldLight, colors.accent.gold, colors.accent.goldDark]}
              style={StyleSheet.absoluteFillObject}
            />
            <PlusIcon color={colors.passport.coverInk} size={14} />
          </View>
        </View>
        <Text
          style={{
            color: colors.accent.gold,
            fontFamily: bodyFont.semibold,
            fontSize: 11,
            letterSpacing: 1.5,
            textTransform: 'uppercase',
            marginTop: 4,
          }}
        >
          Add
        </Text>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
        onDismiss={() => {
          const href = pending.current;
          pending.current = null;
          if (href) router.push(href);
        }}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityLabel="Close"
            style={{ flex: 1, backgroundColor: 'rgba(15, 37, 25, 0.45)' }}
            onPress={() => setOpen(false)}
          />
          <View style={sheetStyle}>
            <View style={{ borderWidth: 1, borderColor: colors.border.paper, borderRadius: 12, overflow: 'hidden' }}>
              {ACTIONS.map((a, i) => (
                <Pressable
                  key={a.label}
                  accessibilityRole="button"
                  onPress={() => choose(a)}
                  style={({ pressed }) => [
                    menuItem,
                    i > 0 && divider,
                    pressed && { backgroundColor: colors.paper.creamWarm },
                  ]}
                >
                  <Ionicons name={a.icon} size={22} color={colors.passport.cover} />
                  <Text style={{ fontFamily: bodyFont.semibold, fontSize: 16, color: colors.ink.primary }}>
                    {a.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={secondaryButton}>
              <Text style={secondaryButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const menuItem = {
  minHeight: 56,
  paddingHorizontal: 16,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 14,
} as const;

const divider = {
  borderTopWidth: 1,
  borderTopColor: colors.border.paperFaint,
} as const;
