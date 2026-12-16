export function BrandMark({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#173026] shadow-sm ring-1 ring-ink/10 ${className}`}
    >
      <img
        src="/images/dinecore-logo.jpg"
        alt="DineCore"
        className="h-full w-full scale-[1.18] object-cover"
      />
    </span>
  );
}

export default function BrandLogo({
  size = 36,
  showWordmark = true,
  wordmarkClassName = "text-lg",
  light = false,
}: {
  size?: number;
  showWordmark?: boolean;
  wordmarkClassName?: string;
  light?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark size={size} />
      {showWordmark && (
        <span className={`font-display font-extrabold tracking-tight ${wordmarkClassName} ${light ? "text-white" : "text-ink"}`}>
          Dine<span className={light ? "text-citrus" : "text-moss"}>Core</span>
        </span>
      )}
    </span>
  );
}
