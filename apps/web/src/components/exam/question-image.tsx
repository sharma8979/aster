/* eslint-disable @next/next/no-img-element -- admin-supplied remote URLs; there is no fixed domain to whitelist for next/image */
export function QuestionImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={className} />;
}
