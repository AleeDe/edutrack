import { ScanStation } from "./scan-station";

// Attendance is inherently live, and the session cookie is read per request.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Scan Attendance — EduTrack",
};

/**
 * The camera-first attendance shortcut.
 *
 * Same administrator session as the rest of the app — middleware sends anyone
 * without it to /login, and refreshes the cookie on every visit so a phone
 * that has signed in once stays signed in.
 *
 * It exists as its own route so it can be saved to a phone's home screen:
 * tapping that icon lands directly on an open camera, instead of loading the
 * dashboard and navigating to Attendance and then into the scan tab.
 */
export default function ScanPage() {
  return <ScanStation />;
}
