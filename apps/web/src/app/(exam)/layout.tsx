export default function ExamGroupLayout({ children }: { children: React.ReactNode }) {
  // Distraction-free: no site header/footer around tests, instructions or results.
  return <div className="min-h-screen bg-background">{children}</div>;
}
