import { prisma } from "./db";
import { putObject, getObject, newKey, extFor } from "./storage";
import { watermarkImage } from "./media";

export async function saveAsset(opts: {
  userId: string; profileId?: string | null; kind: string; buf: Buffer; contentType: string; meta?: Record<string, unknown>; watermark?: boolean;
}) {
  let buf = opts.buf;
  let contentType = opts.contentType;
  if (opts.watermark && contentType.startsWith("image/")) {
    buf = await watermarkImage(buf, extFor(contentType));
    contentType = "image/jpeg";
  }
  const storageKey = await putObject(newKey(`u/${opts.userId}/${opts.kind}`, extFor(contentType)), buf, contentType);
  return prisma.asset.create({
    data: { userId: opts.userId, profileId: opts.profileId ?? null, kind: opts.kind, storageKey, contentType, meta: (opts.meta ?? {}) as object },
  });
}

export async function readAsset(assetId: string) {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
  return { asset: a, buf: await getObject(a.storageKey) };
}

export async function assetRef(assetId: string, label?: string) {
  const { asset, buf } = await readAsset(assetId);
  return { buf, contentType: asset.contentType, label };
}
