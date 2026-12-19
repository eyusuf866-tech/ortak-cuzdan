const nf = (d: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const cache = new Map<number, Intl.NumberFormat>();

/** Türkçe sayı biçimi: 84,67 */
export function fmt(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (!cache.has(digits)) cache.set(digits, nf(digits));
  return cache.get(digits)!.format(v);
}

/** İşaretli değişim: +3,25 / −1,50 */
export function fmtChange(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const s = fmt(Math.abs(v), digits);
  if (v > 0) return `+${s}`;
  if (v < 0) return `−${s}`;
  return s;
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined) return "—";
  return `%${fmt(v, digits)}`;
}

export function fmtDate(v: string | null | undefined, withTime = false): string {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  if (Number.isNaN(d.getTime())) return v;
  return new Intl.DateTimeFormat("tr-TR", withTime ? { dateStyle: "medium", timeStyle: "short" } : { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function fmtDateShort(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(`${v.slice(0, 10)}T00:00:00`);
  return new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short" }).format(d);
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${fmt(n / 1024, 0)} KB`;
  return `${fmt(n / 1024 / 1024, 1)} MB`;
}

/** Türkçe duyarsız arama anahtarı (ı/i, ş/s, ç/c, ğ/g, ö/o, ü/u) */
export function foldTr(s: string): string {
  return s
    .replace(/[İIı]/g, "i")
    .toLocaleLowerCase("tr-TR")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/â/g, "a")
    .replace(/î/g, "i")
    .replace(/û/g, "u")
    .replace(/\s+/g, " ")
    .trim();
}

export function changeTone(v: number | null | undefined, threshold = 0): "up" | "down" | "flat" | "none" {
  if (v === null || v === undefined) return "none";
  if (v > threshold) return "up";
  if (v < -threshold) return "down";
  return "flat";
}
