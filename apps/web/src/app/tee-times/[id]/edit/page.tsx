import TeeTimeFormPage from '../../TeeTimeFormPage'

export const metadata = {
  title: 'Edit tee time — My Golf Passport',
}

export default async function EditTeeTimePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return <TeeTimeFormPage editId={id} />
}
