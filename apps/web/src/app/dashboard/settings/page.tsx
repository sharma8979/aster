import { PasswordForm, ProfileForm, SectionCard } from "@/components/account/account-forms";
import { ThemeSelect } from "@/components/account/theme-select";
import { ResendVerification } from "@/components/account/resend-verification";
import { Badge } from "@/components/ui/badge";
import { requireRole } from "@/lib/auth/guards";
import { EmailOtpToggle } from "@/components/account/email-otp-toggle";
import { mailDeliverable } from "@/lib/mailer";
import { TwoFactorPanel } from "@/components/account/two-factor";
import { twoFactorStatus } from "@/server/services/two-factor";
import { getAccount } from "@/server/services/account";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireRole("STUDENT");
  const [a, tf] = await Promise.all([getAccount(user.id), twoFactorStatus(user.id)]);
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6 lg:p-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-muted">Manage your profile and sign-in details.</p>
      </div>
      <SectionCard title="Account">
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Email</dt>
          <dd className="flex flex-wrap items-center gap-2">{a.email}{a.emailVerified ? <Badge tone="success">Verified</Badge> : <><Badge tone="warning">Not verified</Badge><ResendVerification /></>}</dd>
          <dt className="text-muted">Role</dt><dd><Badge tone={a.role === "STUDENT" ? "neutral" : "brand"}>{a.role}</Badge></dd>
          <dt className="text-muted">Member since</dt><dd>{new Intl.DateTimeFormat("en-IN", { dateStyle: "long" }).format(a.createdAt)}</dd>
        </dl>
      </SectionCard>
      <SectionCard title="Appearance" description="Choose how TestMaster looks. This is saved on this device.">
        <ThemeSelect />
      </SectionCard>
      <SectionCard title="Profile" description="Your name appears on receipts and results.">
        <ProfileForm name={a.name ?? ""} phone={a.phone ?? ""} />
      </SectionCard>
      <SectionCard title="Password" description="Use a password you don't use anywhere else.">
        {a.hasPassword ? <PasswordForm /> : <p className="text-sm text-muted">This account signs in without a password.</p>}
      </SectionCard>
      <SectionCard title="Two-factor authentication" description="Protect your account with a code from your phone, even if your password leaks.">
        <TwoFactorPanel enabled={tf.enabled} recoveryLeft={tf.recoveryCodesLeft} hasPassword={a.hasPassword} />
      </SectionCard>
      <SectionCard title="Email code at sign-in" description="A one-time code sent to your inbox, as an extra step after your password.">
        {a.hasPassword ? <EmailOtpToggle enabled={a.emailOtpLogin} authenticatorOn={a.twoFactorEnabled} canEnable={!!a.emailVerified && !a.signupOtpPending && mailDeliverable()} reason={!mailDeliverable() ? "Email is not set up on this server yet." : "Verify your email address first (see Account above)."} /> : <p className="text-sm text-muted">This account signs in without a password.</p>}
      </SectionCard>
    </main>
  );
}
