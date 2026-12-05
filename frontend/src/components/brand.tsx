import Link from "next/link";
export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link
      href="/"
      className={`brand ${light ? "brand-light" : ""}`}
      aria-label="Прилавок — на главную"
    >
      <span className="brand-mark">
        <img src="/logo.png" alt="" />
      </span>
      <span>
        прилавок<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
