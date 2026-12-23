// Shop-Formular: Zapier schreibt die drei Antworten als „Warenkorb: … · Meta-Werbung: … · Problem: …" in verwendungszweck.
// Neue Fragen im Formular: Kürzel im Zap und hier ergänzen.
const SHOP_QUESTIONS: Record<string, string> = {
  'Warenkorb': 'Wie hoch ist der durchschnittliche Warenkorb?',
  'Meta-Werbung': 'Wie viel wird aktuell monatlich in Meta-Werbung investiert?',
  'Problem': 'Wo hakt es gerade am meisten?',
}

export type FormAnswer = { question: string; answer: string }

// null, wenn der Text nicht aus dem Shop-Formular stammt
export function shopAnswers(verwendungszweck: string | null): FormAnswer[] | null {
  const answers: FormAnswer[] = []
  for (const part of (verwendungszweck || '').split(' · ')) {
    const i = part.indexOf(':')
    const question = i > 0 ? SHOP_QUESTIONS[part.slice(0, i).trim()] : undefined
    if (!question) return null
    const answer = part.slice(i + 1).trim()
    if (answer) answers.push({ question, answer })
  }
  return answers
}
