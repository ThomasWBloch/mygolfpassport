import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { colors } from '@mygolfpassport/shared';

import FeedSubtab from '@/components/social/FeedSubtab';
import FriendsSubtab from '@/components/social/FriendsSubtab';
import LeaderboardSubtab from '@/components/social/LeaderboardSubtab';
import MessagesSubtab from '@/components/social/MessagesSubtab';
import TeeTimesSubtab from '@/components/social/TeeTimesSubtab';
import Pill from '@/components/Pill';
import TopBar from '@/components/TopBar';

type SubTab = 'feed' | 'friends' | 'leaderboard' | 'messages' | 'teetimes';

// Two rows (3 + 2) so every subtab is visible on a narrow phone. Tee times
// sits second so the newest feature isn't the one pushed out of sight.
const TAB_ROWS: { key: SubTab; label: string }[][] = [
  [
    { key: 'feed', label: 'Feed' },
    { key: 'teetimes', label: 'Tee times' },
    { key: 'friends', label: 'Friends' },
  ],
  [
    { key: 'messages', label: 'Messages' },
    { key: 'leaderboard', label: 'Leaderboard' },
  ],
];

const VALID_TABS = new Set<SubTab>(['feed', 'friends', 'leaderboard', 'messages', 'teetimes']);

export default function SocialScreen() {
  // Matches web, where /social defaults to the Feed subtab — overridable via
  // ?tab= so other screens (e.g. Home's "Find friends" CTA) can deep-link
  // straight into a specific subtab.
  const { tab: tabParam, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const initialTab = tabParam && VALID_TABS.has(tabParam as SubTab) ? (tabParam as SubTab) : 'feed';
  const [tab, setTab] = useState<SubTab>(initialTab);

  // The screen stays mounted as a tab, so a later ?tab= (a push tap, the
  // club page's "All open tee times →") must switch the subtab too. `at` is
  // a timestamp those links add so the same tab param still counts as new.
  useEffect(() => {
    if (tabParam && VALID_TABS.has(tabParam as SubTab)) setTab(tabParam as SubTab);
  }, [tabParam, at]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper.cream }}>
      <TopBar />

      <View style={{ paddingTop: 16, paddingBottom: 12, paddingHorizontal: 20, gap: 6 }}>
        {TAB_ROWS.map((row, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 6 }}>
            {row.map((t) => (
              <Pill
                key={t.key}
                label={t.label}
                active={tab === t.key}
                onPress={() => setTab(t.key)}
                fill
              />
            ))}
          </View>
        ))}
      </View>

      {tab === 'feed' && <FeedSubtab onFindFriends={() => setTab('friends')} />}
      {tab === 'friends' && <FriendsSubtab />}
      {tab === 'leaderboard' && <LeaderboardSubtab />}
      {tab === 'messages' && <MessagesSubtab />}
      {tab === 'teetimes' && <TeeTimesSubtab />}
    </View>
  );
}
