'use client';

import { FormEvent, KeyboardEvent, useMemo, useState } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useRouter } from 'next/navigation';
import AgencyCombobox from '../../agency-combobox';
import SortableVisitRow, { type PlaceContact } from './sortable-visit-row';
import VisitEditorModal, { type VisitDraft } from './visit-editor-modal';
import type { PlacePhoto } from './place-photo-carousel';
import TourParticipantsPanel from './tour-participants-panel';

type AgencyOption = { id: string; name: string };
type GuideOption = { id: string; name: string };
type TourFields = {
  name: string; agencyId: string; guideId: string; startDate: string; endDate: string;
  outboundFlightCode: string; outboundDepartureTime: string; outboundArrivalTime: string; outboundDepartureAirport: string; outboundArrivalAirport: string;
  returnFlightCode: string; returnDepartureTime: string; returnArrivalTime: string; returnDepartureAirport: string; returnArrivalAirport: string;
};
type EditTab = 'info' | 'days' | 'participants';
type Visit = { key: string; placeId: string; placeName?: string; photos?: PlacePhoto[]; contact?: PlaceContact; note: string };
type DayPlan = { date: string; visits: Visit[] };
type SavedDayPlan = { date: string; visits: { placeId: string; note?: string }[] };

const DAY_MS = 24 * 60 * 60 * 1000;
const dateFormatter = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function getTourDays(startDate: string, endDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return [];
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
  return Array.from({ length: Math.floor((end - start) / DAY_MS) + 1 }, (_, index) => new Date(start + index * DAY_MS));
}

export default function TourEditForm({ id, initial, agencies, guides, lockedAgencyId, initialDayPlans }: {
  id: string;
  initial: TourFields;
  agencies: AgencyOption[];
  guides: GuideOption[];
  lockedAgencyId?: string;
  initialDayPlans: SavedDayPlan[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [selectedDay, setSelectedDay] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [activeTab, setActiveTab] = useState<EditTab>('info');
  const [visitEditor, setVisitEditor] = useState<VisitDraft | null>(null);
  const [dayPlans, setDayPlans] = useState<DayPlan[]>(() => initialDayPlans.map((plan) => ({
    date: plan.date,
    visits: plan.visits.map((visit, index) => ({ ...visit, note: visit.note || '', key: `${plan.date}-${index}` })),
  })));
  const days = useMemo(() => getTourDays(form.startDate, form.endDate), [form.startDate, form.endDate]);
  const activeDay = Math.min(selectedDay, Math.max(days.length - 1, 0));
  const activeDate = days[activeDay]?.toISOString().slice(0, 10);
  const activeVisits = dayPlans.find((plan) => plan.date === activeDate)?.visits || [];
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function update<K extends keyof TourFields>(key: K, value: TourFields[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setSaved(false);
  }

  function updateVisits(date: string, change: (visits: Visit[]) => Visit[], markDirty = true) {
    setDayPlans((current) => {
      const existing = current.find((plan) => plan.date === date);
      const updated = change(existing?.visits || []);
      return [...current.filter((plan) => plan.date !== date), { date, visits: updated }];
    });
    if (markDirty) setSaved(false);
  }

  function saveVisit(draft: VisitDraft) {
    updateVisits(draft.date, (visits) => draft.key
      ? visits.map((visit) => visit.key === draft.key ? { ...visit, placeId: draft.placeId, placeName: draft.placeName, photos: visit.placeId === draft.placeId ? visit.photos : undefined, contact: visit.placeId === draft.placeId ? visit.contact : undefined, note: draft.note } : visit)
      : [...visits, { key: crypto.randomUUID(), placeId: draft.placeId, placeName: draft.placeName, note: draft.note }]);
    setVisitEditor(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (form.name.trim().length < 2 || form.name.trim().length > 120 || !days.length) {
      setActiveTab('info');
      setError('Tur adını ve başlangıç/bitiş tarihlerini kontrol edin.');
      return;
    }
    const visibleDates = new Set(days.map((day) => day.toISOString().slice(0, 10)));
    const plansToSave = dayPlans.filter((plan) => visibleDates.has(plan.date) && plan.visits.length)
      .map((plan) => ({ date: plan.date, visits: plan.visits.map(({ placeId, note }) => ({ placeId, note })) }));
    const invalidPlan = plansToSave.find((plan) => plan.visits.some((visit) => !visit.placeId));
    if (invalidPlan) {
      setSelectedDay(days.findIndex((day) => day.toISOString().slice(0, 10) === invalidPlan.date));
      setError('Her gezilecek yer için Google Maps sonucundan bir yer seçin.');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const response = await fetch(`/api/tours/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, dayPlans: plansToSave }),
      });
      const data = await response.json();
      if (!response.ok) { setError(data.error || 'Tur güncellenemedi.'); return; }
      setDayPlans((current) => current.filter((plan) => visibleDates.has(plan.date)));
      setSaved(true);
      router.refresh();
    } catch { setError('Bağlantı kurulamadı. Lütfen tekrar deneyin.'); }
    finally { setSaving(false); }
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'ArrowRight' ? Math.min(index + 1, days.length - 1)
      : event.key === 'ArrowLeft' ? Math.max(index - 1, 0)
        : event.key === 'Home' ? 0
          : event.key === 'End' ? days.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setSelectedDay(next);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  function moveEditTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const tabs: EditTab[] = ['info', 'days', 'participants'];
    const next = event.key === 'ArrowRight' ? Math.min(index + 1, tabs.length - 1)
      : event.key === 'ArrowLeft' ? Math.max(index - 1, 0)
        : event.key === 'Home' ? 0
          : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setActiveTab(tabs[next]);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return <form className="tour-edit-form" onSubmit={submit} noValidate>
    <div className="tour-edit-tabs" role="tablist" aria-label="Tur düzenleme bölümleri">
      {([
        ['info', 'Tur Bilgileri'],
        ['days', 'Tur Günleri'],
        ['participants', 'Katılımcılar'],
      ] as const).map(([tab, label], index) => <button
        key={tab}
        type="button"
        role="tab"
        id={`tour-edit-tab-${tab}`}
        aria-selected={activeTab === tab}
        aria-controls={`tour-edit-panel-${tab}`}
        tabIndex={activeTab === tab ? 0 : -1}
        className={`tour-edit-tab${activeTab === tab ? ' active' : ''}`}
        onClick={() => setActiveTab(tab)}
        onKeyDown={(event) => moveEditTab(event, index)}
      >{label}</button>)}
    </div>
    <div id="tour-edit-panel-info" role="tabpanel" aria-labelledby="tour-edit-tab-info" hidden={activeTab !== 'info'}>
    <div className="tour-edit-card">
      <div className="tour-edit-card-heading"><h2>Tur Bilgileri</h2></div>
      <div className="tour-edit-fields user-form">
        <div className="field"><label htmlFor="editTourName">Tur Adı</label><input id="editTourName" value={form.name} onChange={(event) => update('name', event.target.value)} maxLength={120} required /></div>
        <div className="field"><label htmlFor="tourAgency">Acente {!lockedAgencyId && <span className="optional-label">(isteğe bağlı)</span>}</label><AgencyCombobox agencies={agencies} value={form.agencyId} onChange={(agencyId) => update('agencyId', agencyId)} disabled={Boolean(lockedAgencyId)} /></div>
        <div className="field"><label htmlFor="editTourGuide">Rehber <span className="optional-label">(isteğe bağlı)</span></label><select id="editTourGuide" value={form.guideId} onChange={(event) => update('guideId', event.target.value)}><option value="">Rehber seçin</option>{guides.map((guide) => <option key={guide.id} value={guide.id}>{guide.name}</option>)}</select></div>
        <div className="form-row">
          <div className="field"><label htmlFor="editTourStartDate">Başlama Tarihi</label><input id="editTourStartDate" type="date" value={form.startDate} onChange={(event) => update('startDate', event.target.value)} required /></div>
          <div className="field"><label htmlFor="editTourEndDate">Bitiş Tarihi</label><input id="editTourEndDate" type="date" min={form.startDate || undefined} value={form.endDate} onChange={(event) => update('endDate', event.target.value)} required /></div>
        </div>
        <div className="tour-flight-fields">
          <h3>Uçuş Bilgileri</h3>
          <div className="tour-flight-direction">
            <h4>Gidiş Uçuşu</h4>
            <div className="field"><label htmlFor="outboundFlightCode">Uçuş Kodu</label><input id="outboundFlightCode" value={form.outboundFlightCode} onChange={(event) => update('outboundFlightCode', event.target.value.replace(/\s/g, '').toUpperCase())} maxLength={8} placeholder="Örn. TK2714" /></div>
            <div className="form-row">
              <div className="field"><label htmlFor="outboundDepartureTime">Kalkış Saati</label><input id="outboundDepartureTime" type="time" value={form.outboundDepartureTime} onChange={(event) => update('outboundDepartureTime', event.target.value)} /></div>
              <div className="field"><label htmlFor="outboundArrivalTime">Varış Saati</label><input id="outboundArrivalTime" type="time" value={form.outboundArrivalTime} onChange={(event) => update('outboundArrivalTime', event.target.value)} /></div>
            </div>
            <div className="form-row">
              <div className="field"><label htmlFor="outboundDepartureAirport">Kalkış Havalimanı</label><input id="outboundDepartureAirport" value={form.outboundDepartureAirport} onChange={(event) => update('outboundDepartureAirport', event.target.value)} maxLength={120} placeholder="Örn. İstanbul Havalimanı" /></div>
              <div className="field"><label htmlFor="outboundArrivalAirport">Varış Havalimanı</label><input id="outboundArrivalAirport" value={form.outboundArrivalAirport} onChange={(event) => update('outboundArrivalAirport', event.target.value)} maxLength={120} placeholder="Örn. İzmir Adnan Menderes Havalimanı" /></div>
            </div>
          </div>
          <div className="tour-flight-direction">
            <h4>Dönüş Uçuşu</h4>
            <div className="field"><label htmlFor="returnFlightCode">Uçuş Kodu</label><input id="returnFlightCode" value={form.returnFlightCode} onChange={(event) => update('returnFlightCode', event.target.value.replace(/\s/g, '').toUpperCase())} maxLength={8} placeholder="Örn. TK2715" /></div>
            <div className="form-row">
              <div className="field"><label htmlFor="returnDepartureTime">Kalkış Saati</label><input id="returnDepartureTime" type="time" value={form.returnDepartureTime} onChange={(event) => update('returnDepartureTime', event.target.value)} /></div>
              <div className="field"><label htmlFor="returnArrivalTime">Varış Saati</label><input id="returnArrivalTime" type="time" value={form.returnArrivalTime} onChange={(event) => update('returnArrivalTime', event.target.value)} /></div>
            </div>
            <div className="form-row">
              <div className="field"><label htmlFor="returnDepartureAirport">Kalkış Havalimanı</label><input id="returnDepartureAirport" value={form.returnDepartureAirport} onChange={(event) => update('returnDepartureAirport', event.target.value)} maxLength={120} placeholder="Örn. İzmir Adnan Menderes Havalimanı" /></div>
              <div className="field"><label htmlFor="returnArrivalAirport">Varış Havalimanı</label><input id="returnArrivalAirport" value={form.returnArrivalAirport} onChange={(event) => update('returnArrivalAirport', event.target.value)} maxLength={120} placeholder="Örn. İstanbul Havalimanı" /></div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
    <div id="tour-edit-panel-days" role="tabpanel" aria-labelledby="tour-edit-tab-days" hidden={activeTab !== 'days'}>
    <section className="tour-days-card" aria-label="Tur günleri">
      <div className="tour-days-heading"><h2>Tur Günleri</h2><span>{days.length} gün</span></div>
      {days.length ? <>
        <div className="tour-day-tabs" role="tablist" aria-label="Tur günleri">
          {days.map((day, index) => <button
            key={day.toISOString()}
            id={`tour-day-tab-${index}`}
            type="button"
            role="tab"
            aria-selected={activeDay === index}
            aria-controls="tour-day-panel"
            tabIndex={activeDay === index ? 0 : -1}
            className={`tour-day-tab${activeDay === index ? ' active' : ''}`}
            onClick={() => setSelectedDay(index)}
            onKeyDown={(event) => moveTab(event, index)}
          ><strong>{index + 1}. Gün</strong><span>{dateFormatter.format(day)}</span></button>)}
        </div>
        <div id="tour-day-panel" className="tour-day-panel" role="tabpanel" aria-labelledby={`tour-day-tab-${activeDay}`} tabIndex={0}>
          <span className="tour-day-panel-count">{activeDay + 1}. GÜN / {days.length} GÜN</span>
          <h3>{dateFormatter.format(days[activeDay])}</h3>
          <div className="tour-visits-heading"><h4>Gezilecek Yerler</h4><button type="button" className="cancel-button" onClick={() => setVisitEditor({ date: activeDate!, placeId: '', placeName: '', note: '' })}>＋ Yer Ekle</button></div>
          {activeVisits.length ? <DndContext id={`tour-visits-${id}-${activeDate}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
            if (!activeDate || !over || active.id === over.id) return;
            updateVisits(activeDate, (visits) => {
              const from = visits.findIndex((visit) => visit.key === active.id);
              const to = visits.findIndex((visit) => visit.key === over.id);
              return from < 0 || to < 0 ? visits : arrayMove(visits, from, to);
            });
          }}>
            <SortableContext items={activeVisits.map((visit) => visit.key)} strategy={verticalListSortingStrategy}>
              <div className="tour-visits-list">{activeVisits.map((visit, index) => <SortableVisitRow
                key={visit.key}
                visit={visit}
                index={index}
                onDetailsResolved={(placeName, photos, contact) => updateVisits(activeDate!, (visits) => visits.map((item) => item.key === visit.key ? { ...item, placeName, photos, contact } : item), false)}
                onEdit={() => setVisitEditor({ key: visit.key, date: activeDate!, placeId: visit.placeId, placeName: visit.placeName || '', note: visit.note })}
                onRemove={() => updateVisits(activeDate!, (visits) => visits.filter((item) => item.key !== visit.key))}
              />)}</div>
            </SortableContext>
          </DndContext> : <p className="tour-visits-empty">Bu güne henüz gezilecek yer eklenmedi.</p>}
        </div>
      </> : <p className="tour-days-empty">Günleri görmek için geçerli bir başlangıç ve bitiş tarihi seçin.</p>}
    </section>
    </div>
    {activeTab === 'participants' && <TourParticipantsPanel tourId={id} />}
    {activeTab !== 'participants' && <>
      {error && <p className="form-error tour-edit-feedback" role="alert">{error}</p>}
      {saved && <p className="profile-success tour-edit-feedback" role="status">Tur bilgileri kaydedildi.</p>}
      <div className="tour-edit-actions"><button className="save-button" type="submit" disabled={saving}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button></div>
    </>}
    {visitEditor && <VisitEditorModal key={`${visitEditor.date}-${visitEditor.key || 'new'}`} initial={visitEditor} onSave={saveVisit} onClose={() => setVisitEditor(null)} />}
  </form>;
}
