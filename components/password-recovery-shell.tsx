import { Dumbbell } from "lucide-react";
import { PasswordRecoveryForm } from "@/components/password-recovery-form";

export function PasswordRecoveryShell({ mode }: { mode: "request" | "update" }) {
  return <main className="track-app track-auth">
    <section className="track-card" aria-labelledby="auth-title">
      <div className="track-brand"><span><Dumbbell size={21} strokeWidth={2.4} /></span>RepForge</div>
      <h1 id="auth-title">{mode === "request" ? "Reset your password" : "Choose a new password"}</h1>
      <PasswordRecoveryForm mode={mode} />
    </section>
  </main>;
}
