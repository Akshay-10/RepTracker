import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TrackingPage } from "@/components/tracking-page";
import { getIdentity } from "@/lib/auth";
import { getTrackingData } from "@/lib/tracking-data";

export const metadata: Metadata = { title: "Training tracker" };

export default async function Page({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const user = await getIdentity();
  if (!user) redirect("/login");
  const name = typeof user.metadata.name === "string" ? user.metadata.name.trim() : user.email;
  const initials = name.split(/[\s.@]+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "RF";
  const [{ day }, data] = await Promise.all([searchParams, getTrackingData(user.id)]);
  return <TrackingPage key={user.id} userId={user.id} initials={initials} data={data} requestedDay={day} />;
}
