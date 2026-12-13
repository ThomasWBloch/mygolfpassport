import { useLocalSearchParams } from 'expo-router';

import TeeTimeForm from '@/components/TeeTimeForm';
import { useAuth } from '@/lib/auth-context';

/** Post a tee time (spec §4c). `?course=<id>` prefills the course. */
export default function NewTeeTimeScreen() {
  const { session } = useAuth();
  const { course } = useLocalSearchParams<{ course?: string }>();
  if (!session) return null;
  return <TeeTimeForm userId={session.user.id} prefillCourseId={course} />;
}
