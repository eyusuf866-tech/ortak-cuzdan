export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

function messageOf(data: unknown, status: number): string {
  if (data && typeof data === "object" && "detail" in data) {
    const d = (data as { detail: unknown }).detail;
    if (typeof d === "string") return d;
    if (d && typeof d === "object" && "message" in d) return String((d as { message: unknown }).message);
  }
  if (status === 413) return "Dosya çok büyük.";
  if (status >= 500) return "Sunucuda beklenmeyen bir hata oluştu.";
  return "İşlem tamamlanamadı.";
}

type Opts = Omit<RequestInit, "body"> & { body?: unknown; query?: Record<string, string | number | boolean | null | undefined> };

export function buildUrl(path: string, query?: Opts["query"]): string {
  const url = path.startsWith("/api") ? path : `/api${path}`;
  if (!query) return url;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined && v !== "") qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${url}?${s}` : url;
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const { body, query, headers, ...rest } = opts;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(buildUrl(path, query), {
    credentials: "same-origin",
    ...rest,
    headers: { ...(isForm || body === undefined ? {} : { "Content-Type": "application/json" }), ...(headers || {}) },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  if (res.status === 401 && typeof window !== "undefined" && !path.includes("/auth/login")) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    // Oturum düştüğünde tüm uygulama durumunun sıfırlanması için tam sayfa yönlendirme yapılır.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (!window.location.pathname.startsWith("/giris")) window.location.href = `/giris?next=${next}`;
  }
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError(res.status, messageOf(data, res.status), data);
  return data as T;
}

/** Yükleme ilerlemesini gösterebilmek için XHR ile çok parçalı gönderim */
export function uploadWithProgress<T>(path: string, form: FormData, onProgress: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", buildUrl(path));
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* boş yanıt */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, messageOf(data, xhr.status), data));
    };
    xhr.onerror = () => reject(new ApiError(0, "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin."));
    xhr.send(form);
  });
}

export function downloadUrl(path: string, query?: Opts["query"]) {
  const a = document.createElement("a");
  a.href = buildUrl(path, query);
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
