import { supabase, Contact } from './supabase'
import { withRetry } from './fetchRetry'

// Supabase liefert höchstens 1.000 Zeilen pro Abfrage. Deshalb seitenweise laden, bis alle Leads da sind.
const PAGE_SIZE = 1000

export async function fetchAllContacts(assignedTo?: string): Promise<{ data: Contact[] | null; error: { message: string } | null }> {
  const byId = new Map<string, Contact>()
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await withRetry<Contact[]>(() => {
      let query = supabase.from('contacts').select('*')
      if (assignedTo) query = query.eq('assigned_to', assignedTo)
      // Zweite Sortierung nach id: sonst können bei gleichem Datum Leads zwischen zwei Seiten verloren gehen
      return query.order('created_at', { ascending: false }).order('id').range(from, from + PAGE_SIZE - 1)
    })
    // Lieber gar nichts als eine halbe Liste: der Aufrufer behält dann die alten Daten
    if (error || !data) return { data: null, error: error || { message: 'Keine Daten erhalten' } }
    data.forEach(c => byId.set(c.id, c))
    if (data.length < PAGE_SIZE) return { data: Array.from(byId.values()), error: null }
  }
}
