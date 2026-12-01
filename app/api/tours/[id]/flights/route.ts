import { ObjectId } from 'mongodb';
import { NextRequest, NextResponse } from 'next/server';
import { getDatabase } from '@/lib/mongodb';
import { getViewer } from '@/lib/viewer';

export const runtime = 'nodejs';

type FlightRecord = {
  flight_date?: string;
  flight_status?: string;
  airline?: { name?: string };
  flight?: { iata?: string; icao?: string; number?: string };
  departure?: FlightStop;
  arrival?: FlightStop;
};
type FlightStop = { airport?: string; iata?: string; icao?: string; scheduled?: string; estimated?: string; actual?: string; terminal?: string; gate?: string };

function cleanStop(stop?: FlightStop) {
  return {
    airport: stop?.airport || null,
    iata: stop?.iata || null,
    scheduled: stop?.scheduled || null,
    estimated: stop?.estimated || null,
    actual: stop?.actual || null,
    terminal: stop?.terminal || null,
    gate: stop?.gate || null,
  };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: 'Oturum açmanız gerekiyor.' }, { status: 401 });
  if (!viewer.isAdmin && !viewer.agencyId) return NextResponse.json({ error: 'Tur görüntüleme yetkiniz yok.' }, { status: 403 });

  const { id } = await params;
  if (!ObjectId.isValid(id)) return NextResponse.json({ error: 'Geçersiz tur.' }, { status: 400 });
  const direction = request.nextUrl.searchParams.get('direction');
  const code = (request.nextUrl.searchParams.get('code') || '').replace(/\s+/g, '').toUpperCase();
  if (direction !== 'outbound' && direction !== 'return') return NextResponse.json({ error: 'Geçersiz uçuş yönü.' }, { status: 400 });
  if (!/^[A-Z0-9]{2,8}$/.test(code)) return NextResponse.json({ error: 'Geçerli bir uçuş kodu girin.' }, { status: 400 });

  try {
    const db = await getDatabase();
    const tour = await db.collection<{ startDate: Date; endDate: Date }>('tours').findOne(
      { _id: new ObjectId(id), ...(viewer.isAdmin ? {} : { createdByAgencyId: viewer.agencyId! }) },
      { projection: { startDate: 1, endDate: 1 } },
    );
    if (!tour) return NextResponse.json({ error: 'Tur bulunamadı.' }, { status: 404 });
    const date = (direction === 'outbound' ? tour.startDate : tour.endDate).toISOString().slice(0, 10);
    const key = process.env.AVIATIONSTACK_API_KEY;
    if (!key) return NextResponse.json({ error: 'Uçuş servisi henüz yapılandırılmadı.' }, { status: 503 });

    // The flight-code endpoint provides live flights. Future schedules require an airport code.
    const url = new URL('https://api.aviationstack.com/v1/flights');
    url.searchParams.set('access_key', key);
    url.searchParams.set('flight_iata', code);
    url.searchParams.set('limit', '10');
    const today = new Date().toISOString().slice(0, 10);
    if (date <= today) url.searchParams.set('flight_date', date);

    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const payload = await response.json() as { data?: FlightRecord[]; error?: { code?: string } };
    if (!response.ok || payload.error) {
      const providerCode = payload.error?.code;
      const message = providerCode === 'function_access_restricted'
        ? 'Bu tarih için uçuş sorgusu Aviationstack aboneliğinizde kullanılamıyor.'
        : providerCode === 'usage_limit_reached' || providerCode === 'rate_limit_reached'
          ? 'Uçuş servisi kullanım sınırına ulaştı. Daha sonra tekrar deneyin.'
          : 'Uçuş bilgileri alınamadı. Lütfen tekrar deneyin.';
      return NextResponse.json({ error: message }, { status: 502 });
    }
    const flights = (payload.data || []).filter((item) => item.flight?.iata?.toUpperCase() === code || item.flight?.icao?.toUpperCase() === code)
      .slice(0, 5).map((item) => ({
        date: item.flight_date || null,
        code: item.flight?.iata || item.flight?.icao || code,
        airline: item.airline?.name || null,
        status: item.flight_status || null,
        departure: cleanStop(item.departure),
        arrival: cleanStop(item.arrival),
      }));
    return NextResponse.json({ date, flights, isReferenceDate: date > today }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Uçuş servisine bağlanılamadı. Lütfen tekrar deneyin.' }, { status: 502 });
  }
}
