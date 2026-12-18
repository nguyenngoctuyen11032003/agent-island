/**
 * Mô-đun mỏng DUY NHẤT bọc `safeStorage` (DPAPI trên Windows) cho toàn app: mọi nơi cần mã hóa/giải mã bí mật gọi qua đây.
 * KHÔNG import electron: backend (`safeStorage` thật hoặc bản giả trong test) được tiêm vào.
 *
 * Vì sao: Electron 46 gỡ `safeStorage.encryptString/decryptString/isEncryptionAvailable` (đồng bộ, chặn luồng chính). Bản Async
 * (`encryptStringAsync/decryptStringAsync/isAsyncEncryptionAvailable`) có từ Electron 45 và dùng CÙNG định dạng blob: dữ liệu đã lưu bằng
 * bản đồng bộ giải mã được bằng bản Async (tài liệu Electron nói rõ; test `tests/secure/seal.test.ts` kiểm lại bằng safeStorage giả có cả hai
 * bản, và `NOTES/h-secure.md` ghi kết quả chạy Electron thật).
 *
 * Blob: `seal` trả base64 của chuỗi byte do safeStorage sinh ra (giống `encryptString(...).toString("base64")` cũ); `sealBuffer` trả Buffer thô
 * (clip.bin). Không bao giờ log nội dung/khóa.
 */

/** Phần của `Electron.SafeStorage` mà app dùng (bản Async). */
export interface SafeStorageBackend {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export class SealError extends Error {
  constructor(readonly reason: "unavailable" | "encrypt-failed" | "decrypt-failed") {
    super(reason === "unavailable" ? "Kho khóa của Windows (safeStorage) không khả dụng"
      : reason === "encrypt-failed" ? "Không mã hóa được bằng kho khóa của Windows" : "Không giải mã được: khác tài khoản Windows hoặc dữ liệu hỏng");
    this.name = "SealError";
  }
}

export interface OpenResult { text: string; /** Khóa đã xoay/đổi mức bảo vệ: nên `seal` lại giá trị này. */ stale: boolean }

export interface Seal {
  /** Hỏi backend (khởi tạo lười, chỉ sau `app.whenReady`). Lưu kết quả để `availableNow()` đọc đồng bộ. */
  available(): Promise<boolean>;
  /** Kết quả lần `available()` gần nhất (false nếu chưa hỏi). Chỉ để quyết định hiển thị/nhánh đồng bộ, KHÔNG thay `available()` trước khi mã hóa. */
  availableNow(): boolean;
  /** Mã hóa → base64. Ném `SealError`. */
  seal(text: string): Promise<string>;
  /** Mở blob base64. Ném `SealError("decrypt-failed")` nếu sai tài khoản/hỏng. */
  open(blob: string): Promise<string>;
  openEx(blob: string): Promise<OpenResult>;
  sealBuffer(text: string): Promise<Buffer>;
  openBuffer(buf: Buffer): Promise<string>;
  openBufferEx(buf: Buffer): Promise<OpenResult>;
}

/** `backend` vắng (ví dụ chạy ngoài Electron) → mọi thứ "không khả dụng". */
export function createSeal(backend?: SafeStorageBackend | (() => SafeStorageBackend | undefined)): Seal {
  const get = (): SafeStorageBackend | undefined => { try { return typeof backend === "function" ? backend() : backend; } catch { return undefined; } };
  let last = false;
  // Khởi tạo bộ mã hóa Async là việc bất đồng bộ: gộp các lần hỏi đồng thời vào một lời hứa.
  let pending: Promise<boolean> | undefined;
  const available = (): Promise<boolean> => {
    pending ??= (async () => {
      try { last = (await get()?.isAsyncEncryptionAvailable()) === true; } catch { last = false; }
      return last;
    })().finally(() => { pending = undefined; });
    return pending;
  };
  const need = async (): Promise<SafeStorageBackend> => {
    const b = get();
    if (!b || !(await available())) throw new SealError("unavailable");
    return b;
  };
  const sealBuffer = async (text: string): Promise<Buffer> => {
    const b = await need();
    try { return Buffer.from(await b.encryptStringAsync(text)); } catch { throw new SealError("encrypt-failed"); }
  };
  const openBufferEx = async (buf: Buffer): Promise<OpenResult> => {
    const b = await need();
    try {
      const r = await b.decryptStringAsync(buf);
      if (!r || typeof r.result !== "string") throw new Error("bad");
      return { text: r.result, stale: r.shouldReEncrypt === true };
    } catch { throw new SealError("decrypt-failed"); }
  };
  return {
    available,
    availableNow: () => last,
    sealBuffer,
    seal: async (t) => (await sealBuffer(t)).toString("base64"),
    openBufferEx,
    openBuffer: async (buf) => (await openBufferEx(buf)).text,
    openEx: (blob) => openBufferEx(Buffer.from(blob, "base64")),
    open: async (blob) => (await openBufferEx(Buffer.from(blob, "base64"))).text,
  };
}
