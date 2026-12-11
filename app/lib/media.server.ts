// Photo uploads from the admin. The browser shrinks each photo before upload
// (see ImageField in components/staff/common.tsx), so files are small. They go to R2 when a MEDIA bucket is
// bound, otherwise into the D1 `media` table. Both are served from /media/*.

type MediaEnv = { MEDIA?: R2Bucket; DB: D1Database };

const MAX_BYTES = 1_500_000; // after in-browser resizing; D1 rows are capped at 2 MB
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function storeUpload(env: MediaEnv, file: File): Promise<{ url: string } | { error: string }> {
  const ext = TYPES[file.type];
  if (!ext) return { error: "Upload a JPG, PNG or WebP image." };
  if (file.size > MAX_BYTES) return { error: "That image is too large. Try a smaller photo." };
  const id = crypto.randomUUID().replace(/-/g, "");
  if (env.MEDIA) {
    const key = `uploads/${id}.${ext}`;
    await env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    return { url: `/media/${key}` };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  await env.DB.prepare("INSERT INTO media (id, content_type, bytes, size) VALUES (?1, ?2, ?3, ?4)")
    .bind(id, file.type, bytes, bytes.byteLength)
    .run();
  return { url: `/media/${id}.${ext}` };
}

export async function readMedia(env: MediaEnv, path: string): Promise<{ body: BodyInit; type: string } | null> {
  if (path.startsWith("uploads/") && env.MEDIA) {
    const obj = await env.MEDIA.get(path);
    return obj ? { body: obj.body, type: obj.httpMetadata?.contentType ?? "application/octet-stream" } : null;
  }
  const id = path.replace(/\.[a-z]+$/, "");
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const row = await env.DB.prepare("SELECT content_type, bytes FROM media WHERE id = ?1").bind(id).first<{ content_type: string; bytes: number[] | ArrayBuffer }>();
  if (!row) return null;
  const bytes = row.bytes instanceof ArrayBuffer ? new Uint8Array(row.bytes) : new Uint8Array(row.bytes);
  return { body: bytes, type: row.content_type };
}

/**
 * Reads the image fields every admin form shares: an optional upload
 * ("imageFile"), a URL field ("imageUrl") and a "removeImage" checkbox.
 */
export async function resolveImage(env: MediaEnv, form: FormData): Promise<{ imageUrl: string | null } | { error: string }> {
  if (form.get("removeImage") === "on") return { imageUrl: null };
  const file = form.get("imageFile");
  if (file instanceof File && file.size > 0) {
    const stored = await storeUpload(env, file);
    return "error" in stored ? stored : { imageUrl: stored.url };
  }
  const url = String(form.get("imageUrl") ?? "").trim();
  if (!url) return { imageUrl: null };
  if (url.startsWith("/") && !url.startsWith("//")) return { imageUrl: url };
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return { imageUrl: parsed.toString() };
  } catch {
    /* fall through */
  }
  return { error: "Image URL must start with https:// or /." };
}
