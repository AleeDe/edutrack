import type { MetadataRoute } from "next";

/**
 * Makes EduTrack installable to a phone's home screen.
 *
 * `start_url` is /scan rather than the dashboard: the phone is used at the
 * door to mark attendance, so the icon should land on an open camera. The
 * full app is one tap away from there, and stays the default on desktop.
 *
 * `display: standalone` drops the browser chrome, which matters here for more
 * than looks — the address bar and toolbar eat roughly 15% of a phone screen
 * that the camera viewfinder can otherwise use.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "EduTrack — Coaching Center Management",
    short_name: "EduTrack",
    description:
      "Mark attendance by scanning student QR cards, and manage students, fees and invoices.",
    start_url: "/scan",
    display: "standalone",
    orientation: "portrait",
    background_color: "#020617",
    // Matches the scanner's dark background, so the launch splash doesn't
    // flash white before the camera appears.
    theme_color: "#0f172a",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
