import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { getIdentity } from "@/lib/auth";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage() {
  if (await getIdentity()) redirect("/tracking");
  return <AuthShell mode="signup" />;
}
