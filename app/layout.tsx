import type { Metadata, Viewport } from "next";
import "./tracking.css";

export const metadata: Metadata = {
  title: {
    default: "RepForge — Training tracker",
    template: "%s · RepForge",
  },
  description:
    "Weekly workouts, set logging, and weight tracking in one place.",
};

export const viewport: Viewport = {
  themeColor: "#f8f7f3",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
