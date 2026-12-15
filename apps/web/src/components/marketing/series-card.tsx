import Link from "next/link";
import { Clock, FileText, Lock, MinusCircle, Gift } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatPrice } from "@/lib/utils";
import type { SeriesSummary } from "@/server/services/catalogue";

const difficultyTone = { EASY: "success", MEDIUM: "warning", HARD: "danger" } as const;

export function SeriesCard({ s }: { s: SeriesSummary }) {
  return (
    <Link href={`/series/${s.slug}`} className="group block h-full">
      <Card className="flex h-full flex-col p-5 transition-all group-hover:-translate-y-0.5 group-hover:shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <Badge tone="brand">{s.examName}</Badge>
          <Badge tone={difficultyTone[s.difficulty]}>{s.difficulty[0] + s.difficulty.slice(1).toLowerCase()}</Badge>
        </div>
        <h3 className="mt-3 font-semibold leading-snug group-hover:text-brand">{s.title}</h3>
        {s.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{s.description}</p>}
        <dl className="mt-4 grid grid-cols-2 gap-y-1.5 text-xs text-muted">
          <div className="flex items-center gap-1.5"><FileText className="size-3.5" />{s.testCount} tests</div>
          <div className="flex items-center gap-1.5"><Clock className="size-3.5" />{s.totalMinutes} min total</div>
          <div className="flex items-center gap-1.5"><FileText className="size-3.5" />{s.totalQuestions} questions</div>
          <div className="flex items-center gap-1.5"><MinusCircle className="size-3.5" />{s.negativeMarking ? `−${s.negativeMarking} negative` : "No negative"}</div>
        </dl>
        <div className="mt-auto flex items-center justify-between pt-5">
          {s.isFree ? (
            <span className="flex items-center gap-1.5 font-semibold text-success"><Gift className="size-4" />Free</span>
          ) : (
            <span className="flex items-center gap-1.5 font-semibold"><Lock className="size-4 text-muted" />{formatPrice(s.pricePaise)}</span>
          )}
          <span className="text-sm font-medium text-brand">View series →</span>
        </div>
      </Card>
    </Link>
  );
}
