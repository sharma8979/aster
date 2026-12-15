import { auth } from "@/auth";
import { AppShell } from "@/components/layout/app-shell";
import { SiteHeader } from "@/components/layout/site-header";
import { studentNav } from "@/components/layout/student-nav";
import { logoutAction } from "@/server/auth-actions";

/**
 * Wraps public catalogue pages (exams, series, pricing). Signed-in students keep their sidebar while browsing;
 * everyone else gets the normal site header.
 */
export async function CatalogueFrame({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user?.role === "STUDENT") {
    return <AppShell items={studentNav} title="Student" userLabel={session.user.email ?? ""} signOut={logoutAction}>{children}</AppShell>;
  }
  return (<><SiteHeader />{children}</>);
}
