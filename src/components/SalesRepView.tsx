import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase, Contact, Activity, Profile } from '../lib/supabase'
import { LogOut, Phone, Mail, Building2, MessageSquare, TrendingUp, CheckCircle, Clock, AlertCircle, Plus, X, PhoneCall } from 'lucide-react'
import Dashboard from './Dashboard'
import PipelineList from './PipelineList'
import NotReachedMail from './NotReachedMail'
import QuotePanel, { QUOTE_EARLY_STATUSES } from './QuotePanel'
import { useEscape } from '../lib/useEscape'
import { withRetry } from '../lib/fetchRetry'

const STATUS_LABELS: Record<string, { label: string; color: string; activeColor: string; icon: React.ReactNode }> = {
  nicht_kontaktiert: { label: 'Nicht kontaktiert', color: 'bg-ink-100 text-ink-500', activeColor: 'bg-ink-700 text-white', icon: <Clock className="w-3 h-3" /> },
  lead: { label: 'Neu', color: 'bg-brand-50 text-brand-600', activeColor: 'bg-brand-500 text-white', icon: <TrendingUp className="w-3 h-3" /> },
  in_kontakt: { label: 'In Kontakt', color: 'bg-sky-50 text-sky-600', activeColor: 'bg-sky-500 text-white', icon: <MessageSquare className="w-3 h-3" /> },
  nicht_erreicht: { label: 'Nicht erreicht', color: 'bg-orange-50 text-orange-600', activeColor: 'bg-orange-500 text-white', icon: <AlertCircle className="w-3 h-3" /> },
  angebot: { label: 'Angebot', color: 'bg-amber-50 text-amber-600', activeColor: 'bg-amber-500 text-white', icon: <Plus className="w-3 h-3" /> },
  gewonnen: { label: 'Gewonnen', color: 'bg-emerald-50 text-emerald-600', activeColor: 'bg-emerald-500 text-white', icon: <CheckCircle className="w-3 h-3" /> },
  verloren: { label: 'Verloren', color: 'bg-red-50 text-red-500', activeColor: 'bg-red-500 text-white', icon: <X className="w-3 h-3" /> },
}

const formatStamp = (d: Date) => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })

// Notizen am Lead ohne die Einträge, die schon im Verlauf stehen. Übrig bleibt z. B., was der Admin eingetragen hat.
function notesOutsideLog(notes: string | null, activities: Activity[]): string {
  let rest = notes || ''
  for (const act of activities) {
    if (act.type !== 'note' || !act.text) continue
    const text = act.text.replace(/ \(Status: [^()]*\)$/, '')
    rest = rest.replace(`[${formatStamp(new Date(act.created_at))}] ${text}`, () => '')
  }
  return rest.replace(/\n{2,}/g, '\n').trim()
}

// ─── ContactDetail ───────────────────────────────────────────────────────────
interface ContactDetailProps {
  contact: Contact
  onClose: () => void
  onUpdated: () => void
  userId: string
}

function ContactDetail({ contact, onClose, onUpdated, userId }: ContactDetailProps) {
  useEscape(onClose)
  const [activities, setActivities] = useState<Activity[]>([])
  const [notes, setNotes] = useState(contact.notes)
  const [note, setNote] = useState('')
  const [status, setStatus] = useState(contact.pipeline_status || 'lead')
  const [saving, setSaving] = useState(false)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const [myEmail, setMyEmail] = useState<string>('')

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMyEmail(data.user?.email || ''))
  }, [])

  // E-Mail immer im Gmail-Konto der Firma öffnen (z. B. m.harms@yuni-gmbh.de), nicht im privaten Mailprogramm
  const companyMail = myEmail.endsWith('@yuni-gmbh.de') ? myEmail : ''
  const mailHref = (to: string) => companyMail
    ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(companyMail)}&view=cm&fs=1&to=${encodeURIComponent(to)}`
    : `mailto:${to}`

  const fetchActivities = useCallback(async () => {
    const { data } = await supabase
      .from('activities')
      .select('*')
      .eq('contact_id', contact.id)
      .order('created_at', { ascending: false })
    setActivities(data || [])
  }, [contact.id])

  // Notizen frisch laden: die Liste kann älter sein als der letzte Kommentar des Admins
  const fetchNotes = useCallback(async () => {
    const { data, error } = await supabase.from('contacts').select('notes').eq('id', contact.id).single()
    if (!error && data) setNotes(data.notes)
    return { data, error }
  }, [contact.id])

  useEffect(() => {
    fetchActivities()
    fetchNotes()
  }, [fetchActivities, fetchNotes])

  const teamNotes = notesOutsideLog(notes, activities)

  const [originalStatus, setOriginalStatus] = useState(contact.pipeline_status || 'lead')
  const statusChanged = status !== originalStatus
  const hasChanges = statusChanged || note.trim().length > 0

  // Ein gemeinsamer Speichern-Button: Status (falls geändert) + Notiz (falls vorhanden)
  const handleSave = async () => {
    if (!hasChanges || saving) return
    setSaving(true)
    const text = note.trim()
    const update: { pipeline_status?: string; notes?: string } = {}
    if (statusChanged) update.pipeline_status = status
    if (text) {
      // Aktuellen Stand holen, damit zwischenzeitliche Kommentare nicht überschrieben werden
      const current = await fetchNotes()
      if (current.error || !current.data) {
        setSaving(false)
        alert('Notiz konnte nicht gespeichert werden: ' + (current.error?.message || 'Lead nicht gefunden'))
        return
      }
      const { error } = await supabase.from('activities').insert({
        id: crypto.randomUUID(),
        contact_id: contact.id,
        type: 'note',
        text: statusChanged ? `${text} (Status: ${STATUS_LABELS[status]?.label || status})` : text,
        user_id: userId,
      })
      if (error) {
        setSaving(false)
        alert('Notiz konnte nicht gespeichert werden: ' + error.message)
        return
      }
      // Notiz zusätzlich am Lead speichern, damit sie in der Telefonliste (Spalte Notiz) sichtbar ist
      update.notes = `[${formatStamp(new Date())}] ${text}` + (current.data.notes ? `\n${current.data.notes}` : '')
    }
    const { error } = await supabase.from('contacts').update(update).eq('id', contact.id)
    if (error) {
      setSaving(false)
      alert('Speichern fehlgeschlagen: ' + error.message)
      return
    }
    onUpdated()
    setNote('')
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-ink-900/40 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg sm:rounded-2.5xl rounded-t-2.5xl max-h-[92vh] flex flex-col shadow-pop animate-fadeUp">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-ink-100">
          <div className="flex items-center gap-3">
            <div className="avatar w-10 h-10 text-sm">
              {contact.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h3 className="font-bold text-ink-900">{contact.name}</h3>
              {contact.produkt?.includes('3D Modellierung') && (
                <span className="inline-flex mt-0.5 rounded-full bg-violet-100 text-violet-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">3D Modellierung</span>
              )}
              {contact.company && <p className="text-xs text-ink-500">{contact.company}</p>}
              {(contact.verwendungszweck || contact.startzeitpunkt) && (
                <p className="text-[11px] text-brand-600 mt-0.5">{[contact.verwendungszweck, contact.startzeitpunkt].filter(Boolean).join(' · ')}</p>
              )}
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-surface rounded-xl transition-colors">
            <X className="w-5 h-5 text-ink-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Quick action buttons */}
          <div className="flex gap-2.5">
            {contact.phone && (
              <a href={`tel:${contact.phone}`} className="flex-1 flex items-center justify-center gap-2 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-semibold text-sm transition-colors shadow-btn">
                <PhoneCall className="w-4 h-4" />
                Anrufen
              </a>
            )}
            {contact.email && (
              <a href={mailHref(contact.email)} target={companyMail ? '_blank' : undefined} rel="noreferrer" className="flex-1 flex items-center justify-center gap-2 py-3 bg-brand-50 hover:bg-brand-100 text-brand-600 rounded-xl font-semibold text-sm transition-colors">
                <Mail className="w-4 h-4" />
                E-Mail
              </a>
            )}
          </div>
          {contact.email && <NotReachedMail contact={contact} userId={userId} onSent={() => fetchActivities()} />}

          {/* Contact info */}
          <div className="space-y-2">
            {contact.phone && (
              <div className="flex items-center gap-3 p-3 bg-surface rounded-xl">
                <Phone className="w-4 h-4 text-ink-400 flex-shrink-0" />
                <span className="text-sm text-ink-700 num">{contact.phone}</span>
              </div>
            )}
            {contact.email && (
              <div className="flex items-center gap-3 p-3 bg-surface rounded-xl">
                <Mail className="w-4 h-4 text-ink-400 flex-shrink-0" />
                <span className="text-sm text-ink-700">{contact.email}</span>
              </div>
            )}
            {contact.company && (
              <div className="flex items-center gap-3 p-3 bg-surface rounded-xl">
                <Building2 className="w-4 h-4 text-ink-400 flex-shrink-0" />
                <span className="text-sm text-ink-700">{contact.company}</span>
              </div>
            )}
          </div>

          {/* Notizen am Lead, z. B. vom Admin */}
          {teamNotes && (
            <div>
              <p className="label uppercase tracking-wider">Notizen</p>
              <div className="p-3.5 bg-amber-50 rounded-xl border-l-2 border-amber-300">
                <p className="text-sm text-ink-700 whitespace-pre-wrap break-words">{teamNotes}</p>
              </div>
            </div>
          )}

          {/* Status selector */}
          <div>
            <p className="label uppercase tracking-wider">Status setzen</p>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(STATUS_LABELS).map(([key, val]) => (
                <button
                  key={key}
                  onClick={() => setStatus(key)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                    status === key ? val.activeColor + ' shadow-btn' : 'bg-surface text-ink-500 hover:bg-ink-100'
                  }`}
                >
                  {val.icon}
                  {val.label}
                </button>
              ))}
            </div>
          </div>

          {/* Note input */}
          <div>
            <p className="label uppercase tracking-wider">Gesprächsnotiz</p>
            <textarea
              ref={noteRef}
              value={note}
              onChange={e => setNote(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && handleSave()}
              placeholder={"Was wurde besprochen? Rückruf wann? Interesse woran?\n(Strg/Cmd+Enter zum Speichern)"}
              rows={3}
              className="input-soft resize-none"
            />
            {statusChanged && (
              <p className="text-xs text-amber-600 mt-2">
                Status geändert auf „{STATUS_LABELS[status]?.label || status}" – noch nicht gespeichert
              </p>
            )}
            <button
              onClick={handleSave}
              disabled={saving || !hasChanges}
              className="btn-primary w-full mt-2.5"
            >
              {saving ? 'Wird gespeichert…' : 'Speichern'}
            </button>
          </div>

          <QuotePanel contact={contact} onChanged={() => {
            onUpdated(); fetchActivities()
            if (QUOTE_EARLY_STATUSES.includes(originalStatus)) { setOriginalStatus('angebot'); if (!statusChanged) setStatus('angebot') }
          }} />

          {/* Activity log */}
          {activities.length > 0 && (
            <div>
              <p className="label uppercase tracking-wider">Verlauf</p>
              <div className="space-y-2">
                {activities.map(act => (
                  <div key={act.id} className="p-3.5 bg-surface rounded-xl border-l-2 border-brand-300">
                    <p className="text-sm text-ink-700">{act.text || act.description}</p>
                    <p className="text-xs text-ink-400 mt-1 num">
                      {new Date(act.created_at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Types ───────────────────────────────────────────────────────────────────
type Props = { profile: Profile; previewMode?: boolean; onExitPreview?: () => void }

// ─── SalesRepView ────────────────────────────────────────────────────────────
export default function SalesRepView({ profile, previewMode, onExitPreview }: Props) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Contact | null>(null)
  const [activeTab, setActiveTab] = useState<'dashboard' | 'contacts'>('dashboard')
  const [listStage, setListStage] = useState<string | null>(null)

  const fetchContacts = useCallback(async () => {
    const { data, error } = await withRetry(() => supabase
      .from('contacts')
      .select('*')
      .eq('assigned_to', profile.id)
      .order('lead_date', { ascending: false, nullsFirst: false }))
    // Bei Verbindungsfehler alte Liste behalten statt alles auf 0 zu setzen
    if (error) console.error('Kontakte-Fehler:', error)
    else if (data) setContacts(data as Contact[])
    setLoading(false)
  }, [profile.id])

  const fetchActivities = useCallback(async () => {
    const { data, error } = await withRetry(() => supabase
      .from('activities')
      .select('*')
      .order('created_at', { ascending: false }))
    if (!error && data) setActivities(data as Activity[])
  }, [])

  useEffect(() => {
    fetchContacts()
    fetchActivities()
  }, [fetchContacts, fetchActivities])

  // Beim Zurückkehren in den Tab neu laden, damit neue Kommentare und Leads ohne Neuladen erscheinen
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') fetchContacts() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [fetchContacts])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
  }

  const stats = {
    totalContacts: contacts.length,
    totalDeals: contacts.length,
    wonDeals: contacts.filter(c => c.pipeline_status === 'gewonnen').length,
    revenue: contacts.filter(c => c.pipeline_status === 'gewonnen').reduce((sum, c) => sum + (c.price || 0), 0),
    activeLeads: contacts.filter(c => c.pipeline_status === 'lead').length,
    pipelineValue: contacts.filter(c => c.pipeline_status === 'lead').length * 850,
  }

  return (
    <div className="min-h-[100dvh] bg-surface">
      <header className="sticky top-0 z-40 bg-surface/85 backdrop-blur-lg border-b border-ink-200/60 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-brand-500 rounded-xl flex items-center justify-center shadow-btn">
              <span className="text-white font-extrabold text-base">Y</span>
            </div>
            <div className="hidden sm:block">
              <h1 className="text-sm font-extrabold text-ink-900 leading-none tracking-tight">YUNI CRM</h1>
              <p className="text-xs text-ink-500 mt-0.5">{profile.full_name || profile.name || profile.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 bg-white rounded-full p-1 shadow-card">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`navpill !py-1.5 ${activeTab === 'dashboard' ? 'navpill-active' : ''}`}
            >
              Dashboard
            </button>
            <button
              onClick={() => setActiveTab('contacts')}
              className={`navpill !py-1.5 ${activeTab === 'contacts' ? 'navpill-active' : ''}`}
            >
              Telefonliste
              {contacts.length > 0 && (
                <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold num ${activeTab === 'contacts' ? 'bg-white/20 text-white' : 'bg-surface text-ink-500'}`}>
                  {contacts.length}
                </span>
              )}
            </button>
          </div>
          {previewMode ? (
            <button onClick={onExitPreview} className="btn-primary !py-1.5 !px-3 !text-xs">
              Zurück zur Admin-Ansicht
            </button>
          ) : (
            <button onClick={handleSignOut} title="Abmelden" className="btn-ghost !px-2.5">
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>
      {previewMode && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs font-semibold text-amber-800">
          Vorschau: So sieht {profile.name || 'der Vertriebler'} das CRM. Änderungen hier wirken echt.
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : activeTab === 'dashboard' ? (
        <div className="max-w-7xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
          <Dashboard
            stats={stats}
            contacts={contacts}
            deals={[]}
            activities={activities}
            userName={profile.full_name || profile.name}
            onNavigateToContacts={() => { setListStage(null); setActiveTab('contacts') }}
            onSelectContact={setSelected}
            onGoToPipeline={(stage?: string) => { setListStage(stage || null); setActiveTab('contacts') }}
          />
        </div>
      ) : (
        <div className="max-w-7xl mx-auto px-4 pt-4 pb-6 sm:px-6 lg:px-8">
          <PipelineList
            key={listStage || 'all'}
            contacts={contacts}
            onRefresh={fetchContacts}
            onSelectContact={setSelected}
            initialStage={listStage}
          />
        </div>
      )}

      {selected && (
        <ContactDetail
          contact={selected}
          onClose={() => setSelected(null)}
          onUpdated={fetchContacts}
          userId={profile.id}
        />
      )}
    </div>
  )
}
