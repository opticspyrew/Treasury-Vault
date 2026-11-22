import { useState } from "react";
import { useLocation } from "wouter";
import { authApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export function SecurityLockPanel({ email, maskedEmail }: { email: string; maskedEmail: string }) {
  const { verifySecurityOtp } = useAuth();
  const [, navigate] = useLocation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function recover(resend: boolean) {
    setBusy(true); setMessage("");
    try {
      if (resend) {
        await authApi.resendSecurityOtp(email);
        setMessage("If eligible, a new code was sent. Please allow a minute between requests.");
      } else {
        await verifySecurityOtp(email, code);
        navigate("/dashboard");
      }
    } catch (err) { setMessage(err instanceof Error ? err.message : "Recovery failed. Try again."); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-background flex items-center justify-center p-4">
    <section data-testid="security-lock-panel" className="w-full max-w-md bg-card border border-card-border rounded-2xl p-8 space-y-5">
      <h1 className="text-2xl font-bold">Account security locked</h1>
      <p>Enter the six-digit verification code sent to {maskedEmail}. Codes expire after 10 minutes and allow five attempts. Your account stays locked until email verification or an admin unlocks it.</p>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void recover(false); }}>
        <label htmlFor="security-otp">Verification code</label>
        <input id="security-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="w-full bg-muted border border-input rounded-xl p-3" />
        <button disabled={busy || code.length !== 6} type="submit" className="w-full bg-primary text-primary-foreground rounded-xl p-3 disabled:opacity-60">Verify and unlock</button>
      </form>
      <button type="button" disabled={busy} onClick={() => void recover(true)} className="text-primary">Resend code</button>
      {message && <p role="status">{message}</p>}
    </section>
  </main>;
}
