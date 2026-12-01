import type { Metadata } from "next";
import { SettingsContent } from "@/components/settings-content";
import { getIdentity } from "@/lib/auth";
import { getLiveSnapshot } from "@/lib/live-data";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  const viewer = await getIdentity();
  if (!viewer) redirect("/login");
  const data = await getLiveSnapshot(viewer.id);
  return <SettingsContent data={data} email={viewer.email} />;
}
