import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { usePracticeFontSize, useUIFontSize } from './hooks/useSettings'
import { AppShell } from './components/layout/AppShell'
import { ScrollMemory } from './components/layout/ScrollMemory'
import { DailyView } from './components/daily/DailyView'
import { ExamenView } from './components/examen/ExamenView'
import { ExamenHistoryView } from './components/examen/ExamenHistoryView'
import { ConfessionView } from './components/examen/ConfessionView'
import { GuidingQuestionsList } from './components/examen/GuidingQuestionsList'
import { DirecaoView } from './components/examen/DirecaoView'
import { HistoryView } from './components/history/HistoryView'
import { DayDetail } from './components/history/DayDetail'
import { DevocionarioView } from './components/devocionario/DevocionarioView'
import { PrayerReader } from './components/devocionario/PrayerReader'
import { PrayerForm } from './components/devocionario/PrayerForm'
import { PointBookView } from './components/devocionario/PointBookView'
import { PointReader } from './components/devocionario/PointReader'
import { IntencoesView } from './components/intencoes/IntencoesView'
import { SettingsView } from './components/settings/SettingsView'
import { PracticeList } from './components/practice/PracticeList'
import { PracticeDetail } from './components/practice/PracticeDetail'
import { PracticeForm } from './components/practice/PracticeForm'
import { CategoryManager } from './components/practice/CategoryManager'
import { CategoryForm } from './components/practice/CategoryForm'
import { BackupRestore } from './components/settings/BackupRestore'
import { PdfExport } from './components/settings/PdfExport'
import { InstallBanner } from './components/shared/InstallBanner'
import { SyncProvider } from './sync/SyncProvider'
import { scheduleNtAudioWarmUp } from './utils/ntAudio/warmup'
import './db/init' // kicks off first-run seeding + migration (exposes dbReady)

export function App() {
  usePracticeFontSize()
  useUIFontSize()
  // The next listening session of the New Testament, kept on the device.
  useEffect(() => scheduleNtAudioWarmUp(), [])

  return (
    <SyncProvider>
    <BrowserRouter basename="/planoflife">
      <ScrollMemory />
      <InstallBanner />
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<DailyView />} />
          <Route path="/examen" element={<ExamenView />} />
          <Route path="/devocionario" element={<DevocionarioView />} />
          {/* Still routed, just no longer in the bottom bar — reached from
              Configurações → Histórico (the Devocionário took that tab). */}
          <Route path="/history" element={<HistoryView />} />
          <Route path="/settings" element={<SettingsView />} />
        </Route>
        <Route path="/devocionario/new" element={<PrayerForm />} />
        {/* The prayer-intentions list. A static segment, so it outranks :id below. */}
        <Route path="/devocionario/intencoes" element={<IntencoesView />} />
        <Route path="/devocionario/:id" element={<PrayerReader />} />
        <Route path="/devocionario/:id/edit" element={<PrayerForm />} />
        {/* St. Josemaría's books: Caminho, Sulco, Forja (see src/data/escriva.ts). */}
        <Route path="/devocionario/pontos/:book" element={<PointBookView />} />
        <Route path="/devocionario/pontos/:book/:n" element={<PointReader />} />
        <Route path="/history/:date" element={<DayDetail />} />
        <Route path="/examen/history" element={<ExamenHistoryView />} />
        <Route path="/examen/confession" element={<ConfessionView />} />
        <Route path="/examen/questions" element={<GuidingQuestionsList />} />
        <Route path="/examen/direcao" element={<DirecaoView />} />
        <Route path="/examen/:date" element={<ExamenView />} />
        <Route path="/settings/practices" element={<PracticeList />} />
        <Route path="/settings/practices/new" element={<PracticeForm />} />
        <Route path="/settings/practices/:id" element={<PracticeDetail />} />
        <Route path="/settings/practices/:id/edit" element={<PracticeForm />} />
        <Route path="/settings/categories" element={<CategoryManager />} />
        <Route path="/settings/categories/new" element={<CategoryForm />} />
        <Route path="/settings/categories/:id/edit" element={<CategoryForm />} />
        <Route path="/settings/backup" element={<BackupRestore />} />
        <Route path="/settings/pdf" element={<PdfExport />} />
        {/* Unknown paths (e.g. a tab left on a removed route) fall back to the
            daily view instead of rendering a blank screen with no nav. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
    </SyncProvider>
  )
}
