import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <main className="track-app track-auth">
      <section className="track-card">
        <h1>Page not found</h1>
        <Link className="track-link" href="/tracking"><ArrowLeft size={17} /> Back to tracking</Link>
      </section>
    </main>
  );
}
