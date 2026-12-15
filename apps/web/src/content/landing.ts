export const faqs = [
  { q: "Are the mock tests really timed?", a: "Yes. The exam clock runs on our servers from the moment you start, so refreshing the page or losing your connection never gives you extra time — or takes any away." },
  { q: "What happens if my internet drops mid-test?", a: "Your answers are saved automatically as you go. Reconnect and you resume exactly where you left off, with the true remaining time." },
  { q: "How does negative marking work?", a: "Each test shows its marking scheme up front. Wrong answers deduct the stated fraction of the question's marks; unattempted questions never lose marks." },
  { q: "Do I need to pay to get started?", a: "No. Every exam category has free tests. Premium series are a one-time payment per series with no subscription." },
  { q: "How are questions verified?", a: "Questions added from documents are reviewed and approved by an admin before they can appear in any published test." },
  { q: "Will I be able to see solutions?", a: "After you submit, you get a question-by-question breakdown with correct answers, explanations and time spent." },
] as const;

export const reasons = [
  { icon: "Timer", title: "Server-timed exams", body: "A tamper-proof exam clock that survives refreshes and flaky networks." },
  { icon: "BarChart3", title: "Analytics that guide you", body: "Subject and topic breakdowns that show exactly where you lose marks." },
  { icon: "ShieldCheck", title: "Admin-verified questions", body: "Nothing reaches a live test without human review." },
  { icon: "Save", title: "Autosave everything", body: "Never lose progress to a closed tab or dropped connection." },
] as const;
