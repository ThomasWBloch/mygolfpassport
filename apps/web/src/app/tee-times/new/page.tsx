import TeeTimeFormPage from '../TeeTimeFormPage'

export const metadata = {
  title: 'Post a tee time — My Golf Passport',
}

// /tee-times/new[?course=<id>] — ?course pre-fills the course (club page link).
export default async function NewTeeTimePage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>
}) {
  const { course } = await searchParams
  return <TeeTimeFormPage courseId={course} />
}
