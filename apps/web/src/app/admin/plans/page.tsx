import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { PlanDialog } from "@/components/admin/plan-forms";
import { StatusBadge } from "@/components/admin/status-badge";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { durationLabel } from "@/lib/pass-rules";
import { formatPrice } from "@/lib/utils";
import { listPlansAdmin, passCoverage } from "@/server/services/passes";

export const metadata = { title: "Pricing plans · Admin" };

export default async function PlansAdminPage() {
  await requireRole("ADMIN");
  const [plans, cover] = await Promise.all([listPlansAdmin(), passCoverage()]);
  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="All-Access Passes" description={`One purchase unlocks every published series — currently ${cover.series} series, ${cover.tests} tests — including ones added later. Students can still buy single series.`} actions={<PlanDialog />} />
      <Table>
        <thead><tr><Th>Pass</Th><Th>Price</Th><Th>Lasts</Th><Th>Sold</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {plans.map((p) => (
            <tr key={p.id}>
              <Td className="font-medium">{p.name}{p.highlight && <Badge tone="brand" className="ml-2">Most popular</Badge>}{p.description && <p className="text-xs font-normal text-muted">{p.description}</p>}</Td>
              <Td>{formatPrice(p.pricePaise)}</Td>
              <Td>{durationLabel(p.durationDays)}</Td>
              <Td className="tabular-nums">{p._count.purchases}</Td>
              <Td><StatusBadge status={p.status} /></Td>
              <Td><div className="flex items-center justify-end gap-1.5">
                {p.status === "PUBLISHED"
                  ? <ActionButton label="Unpublish" method="PATCH" url={`/api/admin/plans/${p.id}`} body={{ status: "DRAFT" }} confirm="Stop selling this pass? Students who already bought it keep their access." success="Pass unpublished" />
                  : p.status === "DRAFT" ? <ActionButton label="Publish" method="PATCH" url={`/api/admin/plans/${p.id}`} body={{ status: "PUBLISHED" }} variant="default" success="Pass published" /> : null}
                <PlanDialog plan={{ id: p.id, name: p.name, description: p.description, pricePaise: p.pricePaise, durationDays: p.durationDays, features: p.features, highlight: p.highlight, status: p.status, sortOrder: p.sortOrder }} />
                <ActionButton label={p._count.purchases + p._count.subscriptions ? "Archive" : "Delete"} method="DELETE" url={`/api/admin/plans/${p.id}`} variant="danger"
                  confirm={p._count.purchases + p._count.subscriptions ? `“${p.name}” has been sold, so it will be archived (no longer for sale; existing passes keep working).` : `Delete “${p.name}” permanently?`} success="Pass deleted" archivedMessage="Pass archived" />
              </div></Td>
            </tr>
          ))}
          {plans.length === 0 && <tr><Td colSpan={6} className="py-8 text-center text-muted">No passes yet. Create one, for example a yearly pass.</Td></tr>}
        </tbody>
      </Table>
    </main>
  );
}
