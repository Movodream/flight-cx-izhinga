import { redirect } from 'next/navigation';

/** Old address: packing is now one page with tabs. */
export default function Page() {
  redirect('/packing?tab=simulator');
}
