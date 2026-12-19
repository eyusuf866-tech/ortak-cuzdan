export function fmtNum(v: string | number | null | undefined, digits?: number): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = typeof v === "number" ? v : Number(v);
  if (Number.isNaN(n)) return String(v);
  if (digits !== undefined) return new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  // PDF değerinin ondalık hanesini koru (hassasiyet kaybı olmasın)
  const s = typeof v === "string" ? v : String(v);
  const dec = s.includes(".") ? s.split(".")[1].length : 0;
  return new Intl.NumberFormat("tr-TR", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);
}

/** Düzenleme alanında Türkçe ondalık ayırıcı (virgül) ile göster; kayıtta tekrar noktaya çevrilir */
export function trDec(v: string | null | undefined): string {
  return v === null || v === undefined ? "" : String(v).replace(".", ",");
}
