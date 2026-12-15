import { auth } from "@/auth";
import { SiteFooter } from "@/components/layout/site-footer";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  // Signed-in students browse inside their dashboard shell (sidebar), which has no marketing footer.
  const student = (await auth())?.user?.role === "STUDENT";
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex-1">{children}</div>
      {!student && <SiteFooter />}
    </div>
  );
}
