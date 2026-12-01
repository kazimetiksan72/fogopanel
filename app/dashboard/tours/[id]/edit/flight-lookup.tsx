'use client';

import { useState } from 'react';

type Stop = { airport: string | null; iata: string | null; scheduled: string | null; estimated: string | null; actual: string | null; terminal: string | null; gate: string | null };
type Flight = { date: string | null; code: string; airline: string | null; status: string | null; departure: Stop; arrival: Stop };

function formatTime(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' }).format(date);
}

function StopDetails({ label, stop }: { label: string; stop: Stop }) {
  return <div className="flight-stop">
    <strong>{label}</strong>
    <span>{stop.airport || 'Havalimanı bilinmiyor'}{stop.iata ? ` (${stop.iata})` : ''}</span>
    {stop.scheduled && <small>Planlanan: {formatTime(stop.scheduled)}</small>}
    {stop.estimated && <small>Tahmini: {formatTime(stop.estimated)}</small>}
    {stop.actual && <small>Gerçekleşen: {formatTime(stop.actual)}</small>}
    {(stop.terminal || stop.gate) && <small>{[stop.terminal && `Terminal ${stop.terminal}`, stop.gate && `Kapı ${stop.gate}`].filter(Boolean).join(' · ')}</small>}
  </div>;
}

export default function FlightLookup({ tourId, direction, date }: { tourId: string; direction: 'outbound' | 'return'; date: string }) {
  const [code, setCode] = useState('');
  const [flights, setFlights] = useState<Flight[] | null>(null);
  const [searchedDate, setSearchedDate] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const title = direction === 'outbound' ? 'Gidiş Uçuşu' : 'Dönüş Uçuşu';
  const isFutureDate = date > new Date().toISOString().slice(0, 10);

  async function search() {
    if (loading) return;
    const normalized = code.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{2,8}$/.test(normalized)) { setError('Geçerli bir uçuş kodu girin.'); return; }
    setError('');
    setFlights(null);
    setLoading(true);
    try {
      const response = await fetch(`/api/tours/${tourId}/flights?direction=${direction}&code=${encodeURIComponent(normalized)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) { setError(data.error || 'Uçuş bilgileri alınamadı.'); return; }
      setFlights(data.flights);
      setSearchedDate(data.date);
    } catch { setError('Uçuş servisine bağlanılamadı.'); }
    finally { setLoading(false); }
  }

  return <section className="flight-lookup" aria-label={title}>
    <h4>{title}</h4>
    <p>Uçuş koduyla mevcut bilgileri arayın. Tur günü: {date}. Sonuçlar henüz kaydedilmez.</p>
    {isFutureDate && <p className="flight-date-notice">İleri tarihli uçuşlar Aviationstack&apos;te yalnızca uçuş koduyla doğrulanamıyor. Arama güncel uçuş verisini gösterebilir; sonucu tur tarihiyle karşılaştırın.</p>}
    <div className="flight-lookup-controls">
      <input aria-label={`${title} kodu`} placeholder="Örn. TK1234" value={code} maxLength={12} onChange={(event) => { setCode(event.target.value); setFlights(null); setError(''); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void search(); } }} />
      <button type="button" className="cancel-button" disabled={loading} onClick={() => void search()}>{loading ? 'Aranıyor…' : 'Ara'}</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {flights && <div className="flight-results" role="status">
      {flights.length === 0 ? <p>Bu kod için uçuş bulunamadı.{isFutureDate ? ' İleri tarihli uçuşlar için kalkış havalimanı bilgisi de gerekebilir.' : ''}</p> : <>
        {(date !== searchedDate || flights.some((flight) => flight.date !== searchedDate)) && <p className="flight-date-notice">Tur günü için kesinleşmiş uçuş bulunamadı. Aşağıdaki bilgiler farklı tarihteki uçuşlara ait olabilir; tarihleri kontrol edin. Tur tarihini değiştirdiyseniz önce Kaydet&apos;e basın.</p>}
        {flights.map((flight, index) => <article className="flight-result" key={`${flight.code}-${flight.date}-${index}`}>
          <div className="flight-result-title"><strong>{flight.code}</strong><span>{flight.airline || 'Havayolu bilinmiyor'}</span>{flight.date && <span>{flight.date}</span>}{flight.status && <span>{flight.status}</span>}</div>
          <div className="flight-route"><StopDetails label="Kalkış" stop={flight.departure} /><StopDetails label="Varış" stop={flight.arrival} /></div>
        </article>)}
      </>}
    </div>}
  </section>;
}
