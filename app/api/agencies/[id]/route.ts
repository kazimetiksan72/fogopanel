import { MongoServerError, ObjectId } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPhotoContainer } from '@/lib/azure-storage';
import { getDatabase } from '@/lib/mongodb';
import { getViewer } from '@/lib/viewer';

export const runtime = 'nodejs';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: 'Oturum açmanız gerekiyor.' }, { status: 401 });
  if (!viewer.isAdmin) return NextResponse.json({ error: 'Acente düzenleme yetkiniz yok.' }, { status: 403 });

  const { id } = await params;
  if (!ObjectId.isValid(id)) return NextResponse.json({ error: 'Geçersiz acente.' }, { status: 400 });
  let form: FormData;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ error: 'Geçersiz form verisi.' }, { status: 400 }); }
  const name = String(form.get('name') || '').trim();
  const taxNumber = String(form.get('taxNumber') || '').trim();
  const address = String(form.get('address') || '').trim();
  const logo = form.get('logo');
  if ([...form.keys()].some((key) => !['name', 'taxNumber', 'address', 'logo'].includes(key))) {
    return NextResponse.json({ error: 'Geçersiz alan.' }, { status: 400 });
  }
  if (name.length < 2 || name.length > 120 || !/^\d{10}$/.test(taxNumber) || address.length < 5 || address.length > 500) {
    return NextResponse.json({ error: 'Acente adı, 10 haneli VKN ve adres bilgilerini kontrol edin.' }, { status: 400 });
  }

  let logoBytes: Buffer | null = null;
  let logoContentType = '';
  let extension = '';
  if (logo !== null) {
    if (!(logo instanceof File) || logo.size === 0 || logo.size > 10 * 1024 * 1024 ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(logo.type)) {
      return NextResponse.json({ error: 'JPG, PNG veya WebP biçiminde ve en fazla 10 MB bir logo ekleyin.' }, { status: 400 });
    }
    logoBytes = Buffer.from(await logo.arrayBuffer());
    logoContentType = logo.type;
    extension = logo.type === 'image/jpeg' ? 'jpg' : logo.type === 'image/png' ? 'png' : 'webp';
    const validImage = logo.type === 'image/jpeg'
      ? logoBytes[0] === 0xff && logoBytes[1] === 0xd8 && logoBytes[2] === 0xff
      : logo.type === 'image/png'
        ? logoBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        : logoBytes.toString('ascii', 0, 4) === 'RIFF' && logoBytes.toString('ascii', 8, 12) === 'WEBP';
    if (!validImage) return NextResponse.json({ error: 'Logo dosyasının biçimi geçersiz.' }, { status: 400 });
  }

  let uploadedLogoName: string | null = null;
  try {
    const db = await getDatabase();
    const agencies = db.collection<{ logoBlobName?: string; logoContentType?: string }>('agencies');
    const filter = { _id: new ObjectId(id) };
    const existing = await agencies.findOne(filter, { projection: { logoBlobName: 1 } });
    if (!existing) return NextResponse.json({ error: 'Acente bulunamadı.' }, { status: 404 });

    if (logoBytes) {
      uploadedLogoName = `agencies/${randomUUID()}.${extension}`;
      const container = getPhotoContainer();
      await container.createIfNotExists();
      await container.getBlockBlobClient(uploadedLogoName).uploadData(logoBytes, {
        blobHTTPHeaders: { blobContentType: logoContentType },
      });
    }

    const logoVersionFilter = existing.logoBlobName
      ? { logoBlobName: existing.logoBlobName }
      : { $or: [{ logoBlobName: { $exists: false } }, { logoBlobName: null }] };
    const result = await agencies.updateOne(
      logoBytes ? { ...filter, ...logoVersionFilter } : filter,
      { $set: { name, taxNumber, address, ...(uploadedLogoName ? { logoBlobName: uploadedLogoName, logoContentType } : {}), updatedAt: new Date() } },
    );
    if (!result.matchedCount) {
      if (uploadedLogoName) {
        try { await getPhotoContainer().deleteBlob(uploadedLogoName); } catch {}
      }
      return NextResponse.json({ error: 'Acente kaydı değişti. Sayfayı yenileyip tekrar deneyin.' }, { status: 409 });
    }
    if (uploadedLogoName && existing.logoBlobName) {
      await getPhotoContainer().deleteBlob(existing.logoBlobName).catch((error) => console.error('Eski acente logosu silinemedi:', error));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (uploadedLogoName) {
      try { await getPhotoContainer().deleteBlob(uploadedLogoName); } catch {}
    }
    if (error instanceof MongoServerError && error.code === 11000) return NextResponse.json({ error: 'Bu VKN ile kayıtlı bir acente var.' }, { status: 409 });
    console.error('Acente düzenleme hatası:', error);
    return NextResponse.json({ error: 'Acente güncellenemedi. Lütfen tekrar deneyin.' }, { status: 500 });
  }
}
