import { useLocalSearchParams } from 'expo-router';

import TeeTimeForm from '@/components/TeeTimeForm';
import { useAuth } from '@/lib/auth-context';

/** Edit your own tee time (spec §4c). RLS limits the row to its host. */
export default function EditTeeTimeScreen() {
  const { session } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!session || !id) return null;
  return <TeeTimeForm userId={session.user.id} editId={id} />;
}
