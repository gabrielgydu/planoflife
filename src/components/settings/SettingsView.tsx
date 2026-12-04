import { Link } from 'react-router'
import { ClipboardList, FolderOpen, Download, FileText, ChevronRight, Calendar, Sun, Moon, Circle, Sparkles, Check, type LucideIcon } from 'lucide-react'
import { useThemeMode, type ThemeMode } from '../../hooks/useThemeMode'
import { useIndividualReasons, usePracticeFontSize, useUIFontSize, useNovenaStart, useNovenaIntention, type FontSizeLevel } from '../../hooks/useSettings'
import { manualNovenaDayIndex, NOVENA_LENGTH, NOVENA_INTENTION_LABELS, type NovenaIntention } from '../../data/novena'
import { getToday, getTodayStr, formatDateShort, parseDate } from '../../utils/dates'
import { SyncSettingsSection } from '../sync/SyncSettingsSection'

const menuItems: { to: string; label: string; icon: LucideIcon; description: string }[] = [
  // Histórico used to be a bottom-nav tab; the Devocionário took that slot, so the
  // month grid is reached from here instead.
  { to: '/history', label: 'Histórico', icon: Calendar, description: 'Calendário mensal e relatórios' },
  { to: '/settings/practices', label: 'Práticas', icon: ClipboardList, description: 'Gerenciar práticas espirituais' },
  { to: '/settings/categories', label: 'Categorias', icon: FolderOpen, description: 'Organizar categorias' },
  { to: '/settings/backup', label: 'Backup', icon: Download, description: 'Exportar e importar dados' },
  { to: '/settings/pdf', label: 'Exportar PDF', icon: FileText, description: 'Gerar relatório mensal' },
]

const themeOptions: { key: ThemeMode; label: string; icon: LucideIcon }[] = [
  { key: 'light', label: 'Claro', icon: Sun },
  { key: 'dark', label: 'Escuro', icon: Moon },
  { key: 'black', label: 'Preto', icon: Circle },
]

const fontSizeOptions: { key: FontSizeLevel; label: string }[] = [
  { key: 'small', label: 'Pequeno' },
  { key: 'medium', label: 'Médio' },
  { key: 'large', label: 'Grande' },
]

// null = no choice: the reader keeps both intentions in their own section.
const novenaIntentionOptions: { key: NovenaIntention | null; label: string }[] = [
  { key: 'A', label: NOVENA_INTENTION_LABELS.A },
  { key: 'B', label: NOVENA_INTENTION_LABELS.B },
  { key: null, label: 'Mostrar as duas' },
]

export function SettingsView() {
  const [themeMode, setThemeMode] = useThemeMode()
  const [individualReasons, setIndividualReasons] = useIndividualReasons()
  const [practiceFontSize, setPracticeFontSize] = usePracticeFontSize()
  const [uiFontSize, setUIFontSize] = useUIFontSize()

  // Manual novena run: 0-based day index when today falls in an active 9-day
  // run, else null. Starting stores today's date; it auto-ends after nine days.
  const { start: novenaStart, setStart: setNovenaStart } = useNovenaStart()
  const novenaDayIndex = manualNovenaDayIndex(novenaStart, getToday())
  const novenaRunning = novenaDayIndex !== null
  const [novenaIntention, setNovenaIntention] = useNovenaIntention()

  return (
    <div className="min-h-full">
      <header className="sticky top-0 bg-surface-card dark:bg-surface-card-dark border-b border-border dark:border-border-dark z-10">
        <div className="flex items-center justify-center px-4 h-16 mx-auto w-full max-w-2xl">
          <h1 className="font-heading text-lg font-semibold text-text-primary dark:text-text-primary-dark">Configurações</h1>
        </div>
      </header>

      <div className="p-4 space-y-4 mx-auto w-full max-w-2xl">
        <SyncSettingsSection />

        {/* Theme Picker */}
        <section>
          <h2 className="font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest mb-3">
            Tema
          </h2>
          <div className="flex gap-2">
            {themeOptions.map((opt) => (
              <button
                key={opt.key}
                onClick={() => setThemeMode(opt.key)}
                className={`flex-1 py-2.5 px-3 text-sm rounded-lg transition-colors flex items-center justify-center gap-2 ${
                  themeMode === opt.key
                    ? 'bg-btn dark:bg-btn-dark text-btn-text dark:text-btn-dark-text'
                    : 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark hover:bg-border dark:hover:bg-border-dark'
                }`}
              >
                <opt.icon className="w-4 h-4" />
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Font Size - Practice Texts */}
        <section>
          <h2 className="font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest mb-3">
            Tamanho da fonte — Orações
          </h2>
          <div className="flex gap-2">
            {fontSizeOptions.map((opt) => (
              <button
                key={opt.key}
                onClick={() => setPracticeFontSize(opt.key)}
                className={`flex-1 py-2.5 px-3 text-sm rounded-lg transition-colors ${
                  practiceFontSize === opt.key
                    ? 'bg-btn dark:bg-btn-dark text-btn-text dark:text-btn-dark-text'
                    : 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark hover:bg-border dark:hover:bg-border-dark'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Font Size - UI */}
        <section>
          <h2 className="font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest mb-3">
            Tamanho da fonte — Interface
          </h2>
          <div className="flex gap-2">
            {fontSizeOptions.map((opt) => (
              <button
                key={opt.key}
                onClick={() => setUIFontSize(opt.key)}
                className={`flex-1 py-2.5 px-3 text-sm rounded-lg transition-colors ${
                  uiFontSize === opt.key
                    ? 'bg-btn dark:bg-btn-dark text-btn-text dark:text-btn-dark-text'
                    : 'bg-surface-secondary dark:bg-surface-secondary-dark text-text-secondary dark:text-text-secondary-dark hover:bg-border dark:hover:bg-border-dark'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Morning Review */}
        <section>
          <h2 className="font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest mb-3">
            Revisão matinal
          </h2>
          <button
            onClick={() => setIndividualReasons(!individualReasons)}
            className="flex items-center justify-between w-full p-4 bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg"
          >
            <span className="text-sm text-text-primary dark:text-text-primary-dark">Razão individual por prática</span>
            <div
              className={`relative w-10 h-6 rounded-full transition-colors duration-200 ${
                individualReasons ? 'bg-btn dark:bg-btn-dark' : 'bg-border dark:bg-border-dark'
              }`}
            >
              <div
                className={`absolute top-1 w-4 h-4 rounded-full bg-btn-text dark:bg-btn-dark-text shadow transition-transform duration-200 ${
                  individualReasons ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </div>
          </button>
        </section>

        {/* Novena a São Josemaria — start the nine-day novena outside its usual
            17–25 June window; it then shows in the daily list until it ends. */}
        <section>
          <h2 className="font-heading text-xs font-medium text-text-muted dark:text-text-muted-dark uppercase tracking-widest mb-3">
            Novena a São Josemaria
          </h2>
          <div className="p-4 bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg space-y-3">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-primary dark:text-primary-light mt-0.5 shrink-0" />
              {novenaRunning ? (
                <div className="flex-1">
                  <div className="text-sm font-medium text-text-primary dark:text-text-primary-dark">
                    Em andamento — dia {novenaDayIndex + 1} de {NOVENA_LENGTH}
                  </div>
                  <div className="text-xs text-text-muted dark:text-text-muted-dark mt-0.5">
                    Iniciada em {formatDateShort(parseDate(novenaStart!))}. Aparece na lista diária até terminar.
                  </div>
                </div>
              ) : (
                <p className="flex-1 text-xs text-text-muted dark:text-text-muted-dark">
                  Rezar a Novena do Trabalho fora do período habitual (17–25 de junho).
                  Começa hoje e aparece na lista diária durante nove dias.
                </p>
              )}
            </div>
            {/* Which of each day's two intentions to pray. Valid for the June
                novena too, so it shows whether or not a manual run is on. */}
            <div>
              <div className="text-xs text-text-muted dark:text-text-muted-dark mb-2">
                Intenção — mostrada dentro da oração
              </div>
              {/* Outlined + check, not filled: a filled row would read as one
                  more action button next to "Iniciar novena hoje". */}
              <div className="flex flex-col gap-1.5">
                {novenaIntentionOptions.map((opt) => {
                  const selected = novenaIntention === opt.key
                  return (
                    <button
                      key={opt.key ?? 'both'}
                      onClick={() => setNovenaIntention(opt.key)}
                      aria-pressed={selected}
                      className={`w-full flex items-center justify-between gap-2 py-2.5 px-3 text-sm text-left rounded-lg border transition-colors ${
                        selected
                          ? 'border-text-primary dark:border-text-primary-dark bg-surface-card dark:bg-surface-card-dark text-text-primary dark:text-text-primary-dark font-medium'
                          : 'border-border dark:border-border-dark text-text-secondary dark:text-text-secondary-dark hover:bg-border/40 dark:hover:bg-border-dark/40'
                      }`}
                    >
                      {opt.label}
                      {selected && <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />}
                    </button>
                  )
                })}
              </div>
            </div>
            {novenaRunning ? (
              <button
                onClick={() => setNovenaStart(null)}
                className="w-full py-2.5 text-sm rounded-lg border border-border dark:border-border-dark text-text-secondary dark:text-text-secondary-dark hover:bg-border/40 dark:hover:bg-border-dark/40 transition-colors"
              >
                Encerrar novena
              </button>
            ) : (
              <button
                onClick={() => setNovenaStart(getTodayStr())}
                className="w-full py-2.5 text-sm font-medium rounded-lg bg-btn dark:bg-btn-dark text-btn-text dark:text-btn-dark-text hover:opacity-90 transition-opacity"
              >
                Iniciar novena hoje
              </button>
            )}
          </div>
        </section>

        {/* Menu Items */}
        <div className="space-y-2">
          {menuItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex items-center gap-4 p-4 bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg hover:bg-border/50 dark:hover:bg-border-dark/50 transition-colors"
            >
              <item.icon className="w-5 h-5 text-text-secondary dark:text-text-secondary-dark" />
              <div className="flex-1">
                <div className="text-sm font-medium text-text-primary dark:text-text-primary-dark">{item.label}</div>
                <div className="text-xs text-text-muted dark:text-text-muted-dark">{item.description}</div>
              </div>
              <ChevronRight className="w-5 h-5 text-text-muted" />
            </Link>
          ))}
        </div>
      </div>

      <div className="px-4 py-8 text-center">
        <p className="text-xs text-text-muted dark:text-text-muted-dark">Plano de Vida v1.0.0</p>
      </div>
    </div>
  )
}
