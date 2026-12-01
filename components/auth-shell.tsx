import { Dumbbell } from "lucide-react";
import { AuthForm } from "@/components/auth-form";

export function AuthShell({ mode }: { mode: "login" | "signup" }) {
  return <main className="track-app track-auth">
    <section className="track-card" aria-labelledby="auth-title">
      <div className="track-brand"><span><Dumbbell size={21} strokeWidth={2.4} /></span>RepForge</div>
      <h1 id="auth-title">{mode === "login" ? "Sign in" : "Create an account"}</h1>
      <AuthForm mode={mode} />
    </section>
  </main>;
}
