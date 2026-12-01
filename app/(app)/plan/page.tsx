import type { Metadata } from "next";
import { PlanContent } from "@/components/plan-content";
import { getIdentity } from "@/lib/auth";
import { getLiveSnapshot, getExerciseCatalog } from "@/lib/live-data";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Workout Plan",
};

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ day?: string; edit?: string }> }) {
  const viewer = await getIdentity();
  if (!viewer) redirect("/login");
  const [data, catalog, params] = await Promise.all([getLiveSnapshot(viewer.id, "training"), getExerciseCatalog(), searchParams]);
  return (
    <PlanContent
      key={`${params.day ?? "default"}-${params.edit ?? "view"}`}
      plan={data.plan}
      catalog={catalog}
      initialDay={params.day}
      initialEdit={params.edit === "1"}
      initialVariationMode={
        data.preferences.variationMode as "stable" | "moderate" | "high"
      }
    />
  );
}
