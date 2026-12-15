/**
 * Dev-only demo catalogue: examinations, series, tests and generated arithmetic questions
 * (real, verifiable answers). Idempotent: skips if demo series already exist.
 *   npm run db:seed:demo
 */
import { createHash } from "node:crypto";
import { PrismaClient, type Difficulty } from "@prisma/client";

const prisma = new PrismaClient();

type SeriesSeed = {
  category: string; exam: string; examSlug: string; slug: string; title: string; description: string;
  difficulty: Difficulty; pricePaise: number; tests: number; questionsPerTest: number; minutes: number; negative: number;
};

const SERIES: SeriesSeed[] = [
  { category: "ssc", exam: "SSC CGL", examSlug: "ssc-cgl", slug: "ssc-cgl-quant-starter", title: "SSC CGL Quant Starter Pack", description: "Free speed-calculation drills modelled on the SSC CGL Tier-I quantitative section.", difficulty: "EASY", pricePaise: 0, tests: 3, questionsPerTest: 15, minutes: 20, negative: 0.25 },
  { category: "ssc", exam: "SSC CGL", examSlug: "ssc-cgl", slug: "ssc-cgl-tier-1-full-length", title: "SSC CGL Tier-I Full-Length Series", description: "Exam-pattern mock tests with detailed solutions and section-wise analysis.", difficulty: "MEDIUM", pricePaise: 49900, tests: 4, questionsPerTest: 20, minutes: 30, negative: 0.5 },
  { category: "banking", exam: "IBPS PO", examSlug: "ibps-po", slug: "ibps-po-prelims-practice", title: "IBPS PO Prelims Practice Set", description: "Free numerical-ability practice for the IBPS PO preliminary exam.", difficulty: "MEDIUM", pricePaise: 0, tests: 2, questionsPerTest: 15, minutes: 20, negative: 0.25 },
  { category: "banking", exam: "IBPS PO", examSlug: "ibps-po", slug: "ibps-po-mains-pro", title: "IBPS PO Mains Pro Series", description: "High-difficulty mains-level tests with percentile benchmarking.", difficulty: "HARD", pricePaise: 79900, tests: 4, questionsPerTest: 20, minutes: 40, negative: 0.25 },
  { category: "railways", exam: "RRB NTPC", examSlug: "rrb-ntpc", slug: "rrb-ntpc-cbt-1", title: "RRB NTPC CBT-1 Mock Series", description: "Timed CBT-1 mocks with mathematics and reasoning practice.", difficulty: "MEDIUM", pricePaise: 29900, tests: 3, questionsPerTest: 20, minutes: 25, negative: 0.33 },
  { category: "upsc", exam: "UPSC CSE", examSlug: "upsc-cse", slug: "upsc-csat-practice", title: "UPSC CSAT Quant Practice", description: "Free CSAT numerical aptitude warm-ups.", difficulty: "EASY", pricePaise: 0, tests: 2, questionsPerTest: 15, minutes: 20, negative: 0.33 },
];

function question(seed: number, n: number) {
  const a = 11 + ((seed * 7 + n * 3) % 40);
  const b = 3 + ((seed * 5 + n * 2) % 12);
  const correct = a * b;
  const wrong = [correct + b, correct - a, correct + 10].map((v) => (v === correct ? v + 1 : v));
  const values = [correct, ...wrong];
  const shift = (seed + n) % 4; // rotate so the answer isn't always A
  const ordered = values.map((_, i) => values[(i + shift) % 4]);
  return { statement: `What is ${a} × ${b}?`, values: ordered, correct };
}

async function main() {
  if (await prisma.testSeries.findFirst({ where: { slug: SERIES[0].slug } })) {
    console.log("Demo data already present – nothing to do.");
    return;
  }
  const exams = new Map<string, string>();
  let seed = 1;
  for (const s of SERIES) {
    if (!exams.has(s.examSlug)) {
      const cat = await prisma.examCategory.findUniqueOrThrow({ where: { slug: s.category } });
      const ex = await prisma.examination.upsert({
        where: { slug: s.examSlug }, update: {},
        create: { slug: s.examSlug, name: s.exam, categoryId: cat.id, status: "PUBLISHED", description: `${s.exam} preparation` },
      });
      exams.set(s.examSlug, ex.id);
    }
    const series = await prisma.testSeries.create({
      data: {
        examinationId: exams.get(s.examSlug)!, slug: s.slug, title: s.title, description: s.description,
        difficulty: s.difficulty, isFree: s.pricePaise === 0, pricePaise: s.pricePaise, status: "PUBLISHED", publishedAt: new Date(),
      },
    });
    for (let t = 1; t <= s.tests; t++) {
      const marks = 1;
      const test = await prisma.test.create({
        data: {
          seriesId: series.id, title: `${s.title} – Test ${t}`, durationMinutes: s.minutes, sortOrder: t,
          totalMarks: s.questionsPerTest * marks, defaultMarks: marks, defaultNegative: s.negative,
          shuffleQuestions: true, shuffleOptions: true, isFreePreview: t === 1, status: "PUBLISHED", publishedAt: new Date(),
          sections: { create: [{ name: "Quantitative Aptitude", sortOrder: 0 }] },
        },
        include: { sections: true },
      });
      for (let n = 1; n <= s.questionsPerTest; n++) {
        const q = question(seed++, n);
        const hash = createHash("sha256").update(q.statement + q.values.join("|")).digest("hex");
        const created = await prisma.question.create({
          data: {
            statement: q.statement, subject: "Quantitative Aptitude", topic: "Multiplication", difficulty: s.difficulty,
            marks, negativeMarks: s.negative, status: "APPROVED", contentHash: hash,
            explanation: `${q.statement.replace("What is ", "").replace("?", "")} = ${q.correct}`,
            options: { create: q.values.map((v, i) => ({ label: "ABCD"[i], text: String(v), isCorrect: v === q.correct, sortOrder: i })) },
          },
        });
        await prisma.testQuestion.create({
          data: { testId: test.id, sectionId: test.sections[0].id, questionId: created.id, sortOrder: n, marks, negativeMarks: s.negative },
        });
      }
    }
  }
  console.log(`Seeded ${SERIES.length} demo series.`);
}

main().finally(() => prisma.$disconnect());
