import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { getIdentity } from "@/lib/auth";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getIdentity()) redirect("/tracking");
  return <AuthShell mode="login" />;
}
