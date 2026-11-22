import { ObjectId } from 'mongodb';
import { NextResponse } from 'next/server';
import { getPhotoContainer } from '@/lib/azure-storage';
import { getDatabase } from '@/lib/mongodb';
import { getViewer } from '@/lib/viewer';

export const runtime = 'nodejs';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return new Response(null, { status: 401 });
  if (!viewer.isAdmin) return new Response(null, { status: 403 });

  const { id } = await params;
  if (!ObjectId.isValid(id)) return new Response(null, { status: 400 });
  const db = await getDatabase();
  const agency = await db.collection<{ logoBlobName?: string; logoContentType?: string }>('agencies').findOne(
    { _id: new ObjectId(id) },
    { projection: { logoBlobName: 1, logoContentType: 1 } },
  );
  if (!agency?.logoBlobName) return new Response(null, { status: 404 });

  try {
    const bytes = await getPhotoContainer().getBlockBlobClient(agency.logoBlobName).downloadToBuffer();
    return new Response(new Uint8Array(bytes), { headers: {
      'Content-Type': agency.logoContentType || 'application/octet-stream',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch (error) {
    console.error('Acente logosu indirilemedi:', error);
    return new Response(null, { status: 404 });
  }
}
