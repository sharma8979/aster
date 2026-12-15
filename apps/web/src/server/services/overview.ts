import "server-only";
import { prisma } from "@/lib/db/prisma";

export async function getAdminOverview() {
  const [students, exams, series, publishedTests, revenue, purchases, attempts, recentUsers, recentPayments, attemptsByStatus] = await Promise.all([
    prisma.user.count({ where: { role: "STUDENT" } }),
    prisma.examination.count(),
    prisma.testSeries.count(),
    prisma.test.count({ where: { status: "PUBLISHED" } }),
    prisma.payment.aggregate({ where: { status: "CAPTURED" }, _sum: { amountPaise: true } }),
    prisma.purchase.count({ where: { status: "COMPLETED" } }),
    prisma.testAttempt.count(),
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, name: true, email: true, role: true, createdAt: true } }),
    prisma.payment.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, amountPaise: true, status: true, createdAt: true, purchase: { select: { user: { select: { email: true } }, series: { select: { title: true } }, plan: { select: { name: true } } } } } }),
    prisma.testAttempt.groupBy({ by: ["status"], _count: true }),
  ]);
  return {
    students, exams, series, publishedTests, purchases, attempts,
    revenuePaise: revenue._sum.amountPaise ?? 0,
    recentUsers, recentPayments,
    attemptsByStatus: attemptsByStatus.map((a) => ({ status: a.status, count: a._count })),
  };
}

export async function getStudentOverview(userId: string) {
  const [attempts, results, entitlements] = await Promise.all([
    prisma.testAttempt.count({ where: { userId } }),
    prisma.testResult.aggregate({ where: { attempt: { userId } }, _avg: { percentage: true, accuracy: true }, _max: { percentage: true } }),
    prisma.entitlement.count({ where: { userId, status: "ACTIVE" } }),
  ]);
  return {
    attempts, entitlements,
    avgScore: results._avg.percentage, avgAccuracy: results._avg.accuracy, best: results._max.percentage,
  };
}
